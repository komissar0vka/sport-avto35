// Matches ravenol_fitment_raw (brand/model -> required OEM approval codes, scraped with RAVENOL's
// permission — see scrape_ravenol_fitment.mjs and project-sportavto35-vin-search memory) against
// the normalized approval codes already parsed onto product_oil_specs (see
// normalize_oil_specs.mjs / scripts/lib/oilSpecs.mjs) and writes candidate rows into
// fitment_suggestions for human review at /admin/fitment-suggestions.
//
// Never writes directly to product_fitment — this is a staging/proposal table, deliberately, per
// the standing rule that fitment must be human-confirmed (see schema.sql comment + the earlier
// manual pilot in project-sportavto35-vin-search memory: wrong compatibility data is a real
// engine-damage/warranty risk for a real customer).
//
// Re-runnable: re-run any time ravenol_fitment_raw or product_oil_specs changes — upserts on
// (product_id, make, model), never touches rows a human already approved/rejected (only updates
// 'pending' ones, see the WHERE clause on the UPDATE branch). Run normalize_oil_specs.mjs first
// if products have changed since its last run — this script trusts product_oil_specs as-is, it
// doesn't re-parse product text itself.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'
import { oemFamilyForCode, normalizeCode } from './lib/oilSpecs.mjs'
import { loadCatalogMakes } from './lib/makeMatching.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

function oemFamilyMakes(normalizedId) {
  return oemFamilyForCode(normalizedId)?.makes ?? null
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  // Our own catalog's make spellings, so ravenol brand slugs ("mercedes-benz") map onto exactly
  // what decodeVin()/the makes dropdown produce ("Mercedes-Benz") — reuses the same live endpoint
  // the frontend already trusts, not a second hand-rolled list. See lib/makeMatching.mjs for why
  // plain space/dash stripping isn't enough (cars-base.ru's real Lada entry is "Lada (ВАЗ)").
  const catalog = await loadCatalogMakes()
  const resolveMake = catalog.resolve

  console.log('Loading normalized oil specs (product_oil_specs)...')
  // oem_approvals is an array of normalized ids (e.g. "vw50700") — joined against
  // oem_approval_codes for the human-readable canonical_label used as suggestion evidence.
  const specs = await pool.query(
    `SELECT s.product_id, s.oem_approvals, p.title
     FROM product_oil_specs s JOIN products p ON p.id = s.product_id
     WHERE jsonb_array_length(s.oem_approvals) > 0`,
  )
  const codeLabels = new Map((await pool.query(`SELECT id, canonical_label FROM oem_approval_codes`)).rows.map((r) => [r.id, r.canonical_label]))
  const productCodes = specs.rows.map((p) => ({
    id: p.product_id,
    title: p.title,
    codesNorm: new Map(p.oem_approvals.map((id) => [id, codeLabels.get(id) ?? id])),
  }))
  console.log(`${productCodes.length} products have at least one normalized approval code`)

  // Aggregate at the BRAND level (not brand+model) — product_fitment itself is make-level
  // (model='' means "whole make", the convention used everywhere else in this project, including
  // the manual pilot: "Ford", not "Ford Focus" + "Ford Fiesta" + ... individually). Matching per
  // model first and reviewing 75k+ individual (product, model) suggestions turned out completely
  // unreviewable — aggregating to (product, make) cuts that down to a manageable count and keeps
  // the review granularity consistent with how fitment is actually used on the site. Each
  // aggregated approval code still remembers which model names it came from, shown as evidence.
  console.log('Loading ravenol_fitment_raw and aggregating per brand...')
  const raw = await pool.query(`SELECT brand, model, approvals FROM ravenol_fitment_raw WHERE jsonb_array_length(approvals) > 0`)
  const byBrand = new Map() // brandSlug -> Map<normalizedCode, { original, models: Set<string> }>
  for (const row of raw.rows) {
    if (!byBrand.has(row.brand)) byBrand.set(row.brand, new Map())
    const codeMap = byBrand.get(row.brand)
    for (const c of row.approvals) {
      const norm = normalizeCode(c)
      if (!codeMap.has(norm)) codeMap.set(norm, { original: c, models: new Set() })
      codeMap.get(norm).models.add(row.model)
    }
  }
  console.log(`${byBrand.size} distinct brands with approval data`)

  let certain = 0
  let questionable = 0
  let skippedNoMakeMatch = 0
  let skippedAlreadyFitment = 0

  for (const [brandSlug, brandCodeMap] of byBrand) {
    const make = resolveMake(brandSlug)
    if (!make) {
      skippedNoMakeMatch++
      continue
    }
    const modelName = '' // whole-make suggestion, consistent with the rest of product_fitment

    for (const product of productCodes) {
      const matched = []
      const evidenceModels = new Set()
      let familyMatchesMake = false
      for (const [norm, original] of product.codesNorm) {
        const hit = brandCodeMap.get(norm)
        if (hit) {
          matched.push(original)
          for (const m of hit.models) evidenceModels.add(m)
          const familyMakes = oemFamilyMakes(original)
          if (familyMakes?.includes(make)) familyMatchesMake = true
        }
      }
      if (matched.length === 0) continue

      const alreadyConfirmed = await pool.query(`SELECT 1 FROM product_fitment WHERE product_id=$1 AND make=$2 AND (model=$3 OR model='')`, [
        product.id,
        make,
        modelName,
      ])
      if (alreadyConfirmed.rowCount > 0) {
        skippedAlreadyFitment++
        continue
      }

      const confidence = familyMatchesMake ? 'certain' : 'questionable'
      if (confidence === 'certain') certain++
      else questionable++

      // For display: only show codes whose own family is native to this make as evidence — a
      // "certain" Volkswagen match shouldn't list an unrelated Porsche/Chrysler code that merely
      // came along for the ride on the recommended oil's full cert sheet (see the big comment on
      // OEM_FAMILIES in lib/oilSpecs.mjs for why that noise exists in the raw data).
      const displayCodes = familyMatchesMake ? matched.filter((c) => oemFamilyMakes(c)?.includes(make)) : matched

      // Full audit trail, not just the intersection: everything this oil itself carries (so a
      // reviewer can see "it also has 3 unrelated approvals"), and every code RAVENOL associates
      // with this make that's actually native to the make's family (so a reviewer can see the
      // real requirement set even when only one code happened to match).
      const oilApprovals = [...product.codesNorm.values()]
      const vehicleApprovals = [...new Set([...brandCodeMap.values()].map((v) => v.original).filter((c) => oemFamilyMakes(c)?.includes(make)))]

      const modelsArr = [...evidenceModels]
      await pool.query(
        `INSERT INTO fitment_suggestions (id, product_id, make, model, fluid_type, matched_codes, matched_models, matched_model_count, oil_approvals, vehicle_approvals, confidence, source)
         VALUES ($1,$2,$3,$4,'oil',$5,$6,$7,$8,$9,$10,'ravenol')
         ON CONFLICT (product_id, make, model, source) DO UPDATE SET
           matched_codes = $5, matched_models = $6, matched_model_count = $7, oil_approvals = $8, vehicle_approvals = $9, confidence = $10, created_at = now()
         WHERE fitment_suggestions.status = 'pending'`,
        [
          randomUUID(),
          product.id,
          make,
          modelName,
          JSON.stringify(displayCodes),
          JSON.stringify(modelsArr.slice(0, 6)),
          modelsArr.length,
          JSON.stringify(oilApprovals),
          JSON.stringify(vehicleApprovals),
          confidence,
        ],
      )
    }
  }

  console.log(`\nDONE.`)
  console.log(`  certain suggestions:      ${certain}`)
  console.log(`  questionable suggestions: ${questionable}`)
  console.log(`  skipped (brand slug didn't resolve to a known make): ${skippedNoMakeMatch}`)
  console.log(`  skipped (already in product_fitment): ${skippedAlreadyFitment}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
