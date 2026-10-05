// One-off: match_ravenol_fitment.mjs only writes oil_approvals/vehicle_approvals on 'pending'
// rows (its UPDATE ... WHERE status='pending' guard), so the 897 already-approved (and 195
// already-rejected) fitment_suggestions rows never got these two audit columns filled in when
// they were added. This backfills ONLY those two columns, for every row regardless of status —
// never touches matched_codes/confidence/status, so it cannot change what's already live in
// product_fitment. Safe to re-run any time product_oil_specs or ravenol_fitment_raw changes.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'
import { normalizeCode, oemFamilyForCode } from './lib/oilSpecs.mjs'
import { loadCatalogMakes } from './lib/makeMatching.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  const catalog = await loadCatalogMakes()
  const rawBrands = (await pool.query(`SELECT DISTINCT brand FROM ravenol_fitment_raw`)).rows.map((r) => r.brand)
  const makeToSlug = new Map()
  for (const brand of rawBrands) {
    const make = catalog.resolve(brand)
    if (make) makeToSlug.set(make, brand)
  }

  // Cache per-brand vehicle_approvals (native-family codes) — many rows share a make/brand.
  const vehicleApprovalsByMake = new Map()
  async function getVehicleApprovals(make) {
    if (vehicleApprovalsByMake.has(make)) return vehicleApprovalsByMake.get(make)
    const brandSlug = makeToSlug.get(make)
    let result = []
    if (brandSlug) {
      const { rows } = await pool.query(`SELECT DISTINCT jsonb_array_elements_text(approvals) AS code FROM ravenol_fitment_raw WHERE brand=$1`, [
        brandSlug,
      ])
      const seen = new Map() // normalized -> original (first seen)
      for (const r of rows) {
        const id = normalizeCode(r.code)
        if (!seen.has(id)) seen.set(id, r.code)
      }
      result = [...seen.values()].filter((c) => oemFamilyForCode(c)?.makes.includes(make))
    }
    vehicleApprovalsByMake.set(make, result)
    return result
  }

  const specsByProduct = new Map(
    (await pool.query(`SELECT product_id, oem_approvals FROM product_oil_specs`)).rows.map((r) => [r.product_id, r.oem_approvals]),
  )
  const codeLabels = new Map((await pool.query(`SELECT id, canonical_label FROM oem_approval_codes`)).rows.map((r) => [r.id, r.canonical_label]))

  const { rows: suggestions } = await pool.query(`SELECT id, product_id, make FROM fitment_suggestions`)
  console.log(`Backfilling match details for ${suggestions.length} fitment_suggestions rows...`)

  let updated = 0
  for (const s of suggestions) {
    const oilIds = specsByProduct.get(s.product_id) ?? []
    const oilApprovals = oilIds.map((id) => codeLabels.get(id) ?? id)
    const vehicleApprovals = await getVehicleApprovals(s.make)

    await pool.query(`UPDATE fitment_suggestions SET oil_approvals=$1, vehicle_approvals=$2 WHERE id=$3`, [
      JSON.stringify(oilApprovals),
      JSON.stringify(vehicleApprovals),
      s.id,
    ])
    updated++
  }
  console.log(`DONE. Updated ${updated} rows.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
