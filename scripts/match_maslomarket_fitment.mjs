// Matches maslomarket.com's real per-engine vehicle requirements (SAE viscosity range / API /
// ACEA / OEM, scraped in scrape_maslomarket_fitment.mjs) against our own products' normalized
// specs (product_oil_specs) and writes candidates into fitment_suggestions (source='maslomarket')
// for human review at /admin/fitment-review — same staging discipline as the RAVENOL matcher,
// never writes product_fitment directly.
//
// Two confidence tiers, deliberately different rationale than the RAVENOL matcher's OEM-family
// scoping (there is no "which family is this code native to" question here — maslomarket's OEM
// field is already a real per-ENGINE requirement, not a recommended-oil's incidental cert sheet):
//   certain      — maslomarket names a real OEM code (e.g. "Ford M2C913-A") for this exact engine,
//                  AND our product's own parsed oem_approvals includes it. Strongest possible
//                  evidence: an actual manufacturer spec matched against what the product itself
//                  states it holds.
//   questionable — no OEM code available (most rows — maslomarket's OEM field is populated on
//                  only ~1% of rows, mostly Ford), so fall back to ACEA-class + SAE-grade overlap.
//                  Real automotive standards (unlike the RAVENOL-sample false-positive lesson —
//                  this is maslomarket's stated REQUIRED range for the engine, not "what one
//                  vendor happens to sell"), but still queued as questionable rather than certain
//                  since this is a brand-new, not-yet-battle-tested data source — human review
//                  first, same caution applied to every new source in this project.
//
// Trucks are excluded — maslomarket's brand list includes daf/hino/iveco/kamaz/man/scania/
// volvo-trucks/mercedes-benz-truck/renault-truck/foton, which aren't in our passenger-car catalog
// (cars-base.ru) and would resolve to no make anyway via resolveMake, so this is enforced
// implicitly, not via a separate exclude list.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'
import { normalizeCode } from './lib/oilSpecs.mjs'
import { loadCatalogMakes } from './lib/makeMatching.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

// ACEA strings look like "A3/B3 / A3/B4" or "A5/B5 / C1 / C2 / C5" — " / " (space-padded slash)
// separates alternative acceptable classes; a bare "/" inside one class joins the codes that make
// it up (a product must carry ALL codes of at least one class to count as a match, not just any
// single letter overlapping).
function parseAceaClassesReal(raw) {
  if (!raw) return []
  const normalized = raw.replace(/С/g, 'C')
  return normalized
    .split(/\s+\/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => token.split('/').map((c) => c.trim().toUpperCase()))
}

function parseSaeGrades(raw) {
  if (!raw) return []
  return raw
    .split(/\s*\/\s*/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
}

function parseOemCodes(raw) {
  if (!raw) return []
  return raw
    .split(/\s*\/\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  const catalog = await loadCatalogMakes()
  const resolveMake = catalog.resolve

  console.log('Loading maslomarket requirements...')
  const { rows: reqRows } = await pool.query(`SELECT brand, full_title, chars FROM maslomarket_fitment_raw WHERE scraped_at IS NOT NULL`)

  // Aggregate to (make) level, unioning every requirement variant seen across all engines of that
  // make — mirrors how product_fitment itself is make-level, and how the RAVENOL matcher works.
  const byMake = new Map() // make -> { oemCodes: Set<normalized -> original>, aceaClasses: Array<string[]>, saeGrades: Set }
  let skippedNoMake = 0
  for (const r of reqRows) {
    const make = resolveMake(r.brand)
    if (!make) {
      skippedNoMake++
      continue
    }
    if (!byMake.has(make)) byMake.set(make, { oemCodes: new Map(), aceaClasses: [], saeGrades: new Set() })
    const agg = byMake.get(make)
    for (const code of parseOemCodes(r.chars?.OEM)) agg.oemCodes.set(normalizeCode(code), code)
    for (const cls of parseAceaClassesReal(r.chars?.ACEA)) agg.aceaClasses.push(cls)
    for (const g of parseSaeGrades(r.chars?.['Вязкость SAE'])) agg.saeGrades.add(g)
  }
  console.log(`${byMake.size} makes resolved, ${skippedNoMake} rows skipped (no matching catalog make — trucks etc.)`)

  console.log('Loading our own product oil specs...')
  const { rows: specRows } = await pool.query(
    `SELECT s.product_id, s.sae, s.acea, s.oem_approvals FROM product_oil_specs s WHERE s.sae IS NOT NULL OR jsonb_array_length(s.oem_approvals) > 0`,
  )
  const codeLabels = new Map((await pool.query(`SELECT id, canonical_label FROM oem_approval_codes`)).rows.map((r) => [r.id, r.canonical_label]))

  // Readable "what this make requires" summary per make, for the explainability UI (matches the
  // RAVENOL matcher's vehicle_approvals column) — OEM codes when maslomarket has any, otherwise the
  // union of every ACEA class / SAE grade seen across that make's engines.
  function vehicleApprovalsFor(make) {
    const agg = byMake.get(make)
    if (agg.oemCodes.size) return [...agg.oemCodes.values()]
    const aceaSummary = agg.aceaClasses.map((cls) => cls.join('/'))
    return [...new Set(aceaSummary)].slice(0, 10)
  }

  let certain = 0
  let questionable = 0
  let skippedAlreadyFitment = 0

  for (const [make, agg] of byMake) {
    const modelName = ''
    for (const spec of specRows) {
      const productOemIds = new Set(spec.oem_approvals)
      const oemMatches = [...agg.oemCodes.entries()].filter(([id]) => productOemIds.has(id))

      const productAcea = new Set((spec.acea ?? []).map((c) => c.toUpperCase()))
      const aceaMatchedClass = agg.aceaClasses.find((cls) => cls.every((c) => productAcea.has(c)))
      const saeMatches = spec.sae && agg.saeGrades.has(spec.sae.toUpperCase())

      let confidence = null
      let matchedCodes = []
      if (oemMatches.length > 0) {
        confidence = 'certain'
        matchedCodes = oemMatches.map(([, original]) => original)
      } else if (aceaMatchedClass && saeMatches) {
        confidence = 'questionable'
        matchedCodes = [...aceaMatchedClass, spec.sae].filter(Boolean)
      }
      if (!confidence) continue

      const alreadyConfirmed = await pool.query(`SELECT 1 FROM product_fitment WHERE product_id=$1 AND make=$2 AND (model=$3 OR model='')`, [
        spec.product_id,
        make,
        modelName,
      ])
      if (alreadyConfirmed.rowCount > 0) {
        skippedAlreadyFitment++
        continue
      }

      if (confidence === 'certain') certain++
      else questionable++

      const oilApprovals = spec.oem_approvals.map((id) => codeLabels.get(id) ?? id)
      await pool.query(
        `INSERT INTO fitment_suggestions (id, product_id, make, model, fluid_type, matched_codes, oil_approvals, vehicle_approvals, confidence, source)
         VALUES ($1,$2,$3,$4,'oil',$5,$6,$7,$8,'maslomarket')
         ON CONFLICT (product_id, make, model, source) DO UPDATE SET
           matched_codes = $5, oil_approvals = $6, vehicle_approvals = $7, confidence = $8, created_at = now()
         WHERE fitment_suggestions.status = 'pending'`,
        [randomUUID(), spec.product_id, make, modelName, JSON.stringify(matchedCodes), JSON.stringify(oilApprovals), JSON.stringify(vehicleApprovalsFor(make)), confidence],
      )
    }
  }

  console.log(`\nDONE.`)
  console.log(`  certain suggestions:      ${certain}`)
  console.log(`  questionable suggestions: ${questionable}`)
  console.log(`  skipped (already in product_fitment): ${skippedAlreadyFitment}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
