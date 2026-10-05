// RAVENOL's 'questionable' tier exists because a matched code's family isn't native to the make
// (the "full cert sheet" problem — see lib/oilSpecs.mjs's OEM_FAMILIES comment) — not safe to
// bulk-approve on its own. But for any make maslomarket.com also covers, we now have a genuinely
// independent second source: a real per-engine required SAE/ACEA range, built by a completely
// different method (maslomarket's own vehicle database, not RAVENOL's recommended-oil cert
// sheets). When BOTH sources agree — RAVENOL matched *some* code AND the product's own ACEA/SAE
// independently satisfies maslomarket's real requirement for that make — that's real
// cross-validated evidence, not a coincidence of one noisy source. This script promotes exactly
// that intersection to product_fitment and marks both suggestion rows approved. Everything else
// (RAVENOL-questionable for a make maslomarket doesn't cover, or where the ACEA/SAE doesn't
// independently line up) is left pending for manual review — never auto-approved on RAVENOL's
// evidence alone.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'
import { loadCatalogMakes } from './lib/makeMatching.mjs'
import { normalizeCode } from './lib/oilSpecs.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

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
  return raw.split(/\s*\/\s*/).map((s) => s.trim().toUpperCase()).filter(Boolean)
}
function parseOemCodes(raw) {
  if (!raw) return []
  return raw.split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean)
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const catalog = await loadCatalogMakes()

  const rawBrands = (await pool.query(`SELECT DISTINCT brand FROM maslomarket_fitment_raw`)).rows.map((r) => r.brand)
  const makeToSlug = new Map()
  for (const brand of rawBrands) {
    const make = catalog.resolve(brand)
    if (make) makeToSlug.set(make, brand)
  }
  console.log(`${makeToSlug.size} makes have maslomarket coverage to cross-check against.`)

  // Build the same per-make requirement aggregate match_maslomarket_fitment.mjs uses.
  const requirementByMake = new Map()
  async function getRequirement(make) {
    if (requirementByMake.has(make)) return requirementByMake.get(make)
    const brand = makeToSlug.get(make)
    const req = { oemCodes: new Set(), aceaClasses: [], saeGrades: new Set() }
    if (brand) {
      const { rows } = await pool.query(`SELECT chars FROM maslomarket_fitment_raw WHERE brand=$1`, [brand])
      for (const r of rows) {
        for (const code of parseOemCodes(r.chars?.OEM)) req.oemCodes.add(normalizeCode(code))
        for (const cls of parseAceaClassesReal(r.chars?.ACEA)) req.aceaClasses.push(cls)
        for (const g of parseSaeGrades(r.chars?.['Вязкость SAE'])) req.saeGrades.add(g)
      }
    }
    requirementByMake.set(make, req)
    return req
  }

  const { rows: pending } = await pool.query(
    `SELECT fs.id, fs.product_id, fs.make, fs.model FROM fitment_suggestions fs WHERE fs.source='ravenol' AND fs.status='pending'`,
  )
  console.log(`Checking ${pending.length} pending RAVENOL-questionable suggestions...`)

  const specByProduct = new Map(
    (await pool.query(`SELECT product_id, sae, acea, oem_approvals FROM product_oil_specs`)).rows.map((r) => [r.product_id, r]),
  )

  let noMaslomarketCoverage = 0
  let notIndependentlyConfirmed = 0
  let confirmed = 0

  for (const row of pending) {
    if (!makeToSlug.has(row.make)) {
      noMaslomarketCoverage++
      continue
    }
    const req = await getRequirement(row.make)
    const spec = specByProduct.get(row.product_id)
    if (!spec) {
      notIndependentlyConfirmed++
      continue
    }

    const productOemIds = new Set(spec.oem_approvals)
    const oemOk = [...req.oemCodes].some((id) => productOemIds.has(id))
    const productAcea = new Set((spec.acea ?? []).map((c) => c.toUpperCase()))
    const aceaOk = req.aceaClasses.some((cls) => cls.every((c) => productAcea.has(c)))
    const saeOk = spec.sae && req.saeGrades.has(spec.sae.toUpperCase())

    if (!(oemOk || (aceaOk && saeOk))) {
      notIndependentlyConfirmed++
      continue
    }

    confirmed++
    const r = await pool.query(
      `INSERT INTO product_fitment (id, product_id, make, model) VALUES ($1,$2,$3,$4) ON CONFLICT (product_id, make, model) DO NOTHING`,
      [randomUUID(), row.product_id, row.make, row.model || ''],
    )
    await pool.query(`UPDATE fitment_suggestions SET status='approved', reviewed_at=now() WHERE id=$1`, [row.id])
    if (r.rowCount === 0) {
      // already had fitment from elsewhere — fine, suggestion is still marked approved/consistent
    }
  }

  console.log(`\nDONE.`)
  console.log(`  cross-validated and approved: ${confirmed}`)
  console.log(`  no maslomarket coverage for this make (left pending): ${noMaslomarketCoverage}`)
  console.log(`  maslomarket covers the make but doesn't independently confirm this product (left pending): ${notIndependentlyConfirmed}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
