// Shadow-mode diagnostic — per the plan: formalize evaluateOilAgainstRequirement() first, run it
// read-only against the 897 already-approved 'certain' fitment_suggestions, see where SAE agrees/
// disagrees/is unknown, and manually inspect real conflicts BEFORE any SAE/ACEA logic is wired
// into the live matcher or admin UI. Writes NOTHING to the DB — pure reporting.
//
// For each approved row we already know the OEM code(s) matched (matched_codes) and which real
// RAVENOL evidence models carried them (matched_models, up to 6 sampled at match time — re-derives
// the FULL set here by re-querying ravenol_fitment_raw for exact matches, not just the sample).
// The "required SAE" for that vehicle is proxied by parsing SAE out of RAVENOL's own recommended
// oil_product_name for those evidence rows — the only per-vehicle viscosity signal we have without
// a paid TecDoc-class source.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'
import { parseOilSpecs, normalizeCode, evaluateOilAgainstRequirement } from './lib/oilSpecs.mjs'
import { loadCatalogMakes } from './lib/makeMatching.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  const { rows: approved } = await pool.query(
    `SELECT fs.id, fs.product_id, fs.make, fs.matched_codes, p.title
     FROM fitment_suggestions fs JOIN products p ON p.id = fs.product_id
     WHERE fs.status='approved' AND fs.confidence='certain'`,
  )
  console.log(`Evaluating ${approved.length} approved 'certain' fitment rows in shadow mode...\n`)

  const specsByProduct = new Map(
    (await pool.query(`SELECT product_id, sae, acea, api, oem_approvals FROM product_oil_specs`)).rows.map((r) => [
      r.product_id,
      { sae: r.sae, acea: r.acea, api: r.api, oemApprovals: r.oem_approvals },
    ]),
  )

  // brand slug -> make, same direction we need here is make -> brand slug (reverse of the
  // matcher's cars-base.ru lookup) — cheap to rebuild from ravenol_fitment_raw's own distinct
  // brands joined against cars-base.ru rather than hardcoding a second map. See
  // lib/makeMatching.mjs for why plain space/dash stripping silently failed for Lada specifically
  // (cars-base.ru's real entry is "Lada (ВАЗ)") — this file used to have a comment here claiming
  // "spot-checked earlier: 'lada' matches fine", which was never actually true.
  const catalog = await loadCatalogMakes()
  const makeToSlug = new Map()
  for (const [key, make] of catalog.byKey) makeToSlug.set(make, key) // initial guess, overridden below by real observed brands
  const rawBrands = (await pool.query(`SELECT DISTINCT brand FROM ravenol_fitment_raw`)).rows.map((r) => r.brand)
  for (const brand of rawBrands) {
    const make = catalog.resolve(brand)
    if (make) makeToSlug.set(make, brand)
  }

  const tally = { seen_in_sample: 0, not_seen_in_sample: 0, no_sample: 0, oil_sae_unparsed: 0 }
  const notSeenInSample = []

  for (const row of approved) {
    const oilSpec = specsByProduct.get(row.product_id)
    if (!oilSpec) continue // shouldn't happen — every 'масло' product got parsed
    const requiredOem = row.matched_codes.map((c) => normalizeCode(c))
    const brandSlug = makeToSlug.get(row.make)

    let requiredSae = []
    if (brandSlug) {
      // Matched by normalized code, not raw-string equality — our product's matched_codes label
      // text and RAVENOL's own scraped label for the "same" code can differ in casing/spacing
      // (that's the entire reason oem_approval_codes/normalizeCode exists), so comparing the
      // arrays directly in SQL (?| / string equality) would silently miss real matches.
      const { rows: brandRows } = await pool.query(`SELECT oil_product_name, approvals FROM ravenol_fitment_raw WHERE brand=$1`, [brandSlug])
      const saeSet = new Set()
      for (const r of brandRows) {
        const rowCodes = r.approvals.map((c) => normalizeCode(c))
        if (!requiredOem.some((id) => rowCodes.includes(id))) continue
        if (!r.oil_product_name) continue
        const parsed = parseOilSpecs(r.oil_product_name)
        if (parsed.sae) saeSet.add(parsed.sae)
      }
      requiredSae = [...saeSet]
    }

    const evalResult = evaluateOilAgainstRequirement(oilSpec, { oem: requiredOem, sae: requiredSae })
    tally[evalResult.sae.observation]++
    if (evalResult.sae.observation === 'not_seen_in_sample') {
      notSeenInSample.push({ title: row.title, make: row.make, oilSae: evalResult.sae.oil, sample: evalResult.sae.sample })
    }
  }

  // Deliberately NOT calling these "conflicts" or "mismatches" — see evaluateOilAgainstRequirement's
  // header comment. RAVENOL's oil_product_name is a sample of what THEY recommend, not an
  // exhaustive list of every SAE grade an OEM code permits (VW 502.00 alone is genuinely held by
  // 0W-30 through 5W-50 oils). A row landing in "not seen in sample" means exactly that and
  // nothing more — it is NOT evidence of a wrong fitment row. Manually inspected all of these on
  // 2026-08-20: overwhelmingly different-but-equally-valid viscosity grades for the same OEM
  // code, not real errors. Do not treat this number as an error count.
  console.log('SAE observation vs. RAVENOL sample, across the 897 approved fitment rows:')
  console.log(`  seen_in_sample:     ${tally.seen_in_sample}`)
  console.log(`  not_seen_in_sample: ${tally.not_seen_in_sample}  (oil's SAE just isn't among the few grades RAVENOL's sample happened to show — NOT an error count, see header comment)`)
  console.log(`  no_sample:          ${tally.no_sample}  (RAVENOL had no parseable SAE for any evidence row)`)
  console.log(`  oil_sae_unparsed:   ${tally.oil_sae_unparsed}  (this product's own SAE didn't parse)`)
  console.log()
  if (notSeenInSample.length) {
    console.log("Rows where the oil's SAE wasn't among RAVENOL's sample (informational only, not errors):")
    for (const c of notSeenInSample) {
      console.log(`  - [${c.make}] ${c.title}`)
      console.log(`      oil SAE: ${c.oilSae}   RAVENOL sample SAE: ${c.sample.join(', ')}`)
    }
  }
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
