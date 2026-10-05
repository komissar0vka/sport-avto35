// Parses every oil product's own 1C title+description (already real manufacturer copy — see
// scripts/lib/oilSpecs.mjs) into structured columns on product_oil_specs, and upserts every OEM
// approval code it recognizes into oem_approval_codes (the reference table that collapses "VW
// 50700"/"VW 507 00"/"VW-507.00" into one canonical row).
//
// specifications_raw keeps the exact source text used for this parse — the audit trail. Re-run
// this any time products change (re-import, admin edit); it always re-parses fresh, never trusts
// a stale product_oil_specs row.
//
// Does NOT touch product_fitment or fitment_suggestions — this only builds the normalized layer
// those tables can consume. See match_ravenol_fitment.mjs for the matching step itself.
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'
import { parseOilSpecs } from './lib/oilSpecs.mjs'

dotenv.config({ path: '/root/sport-avto35/server/.env', quiet: true })

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  // LEFT JOINs product_manufacturer_specs (scrape_motul_specs.mjs / scrape_liquimoly_specs.mjs) —
  // real OEM approval text pulled from a product's own manufacturer page, for products whose 1C
  // title/description doesn't carry the codes itself. Matches what match_ravenol_fitment.mjs used
  // to include inline before this normalization layer existed.
  const { rows } = await pool.query(
    `SELECT p.id, p.title, p.description, s.approvals_text AS manufacturer_specs
     FROM products p LEFT JOIN product_manufacturer_specs s ON s.product_id = p.id
     WHERE p.source='1c' AND p.title ILIKE '%масло%'`,
  )
  console.log(`Parsing ${rows.length} oil products...`)

  let withOemApprovals = 0
  let withSae = 0
  const newCodes = new Set()

  for (const p of rows) {
    const raw = `${p.title ?? ''}\n${p.description ?? ''}\n${p.manufacturer_specs ?? ''}`.trim()
    const specs = parseOilSpecs(raw)
    if (specs.oemApprovals.length) withOemApprovals++
    if (specs.sae) withSae++

    for (const a of specs.oemApprovals) {
      if (newCodes.has(a.id)) continue
      newCodes.add(a.id)
      await pool.query(
        `INSERT INTO oem_approval_codes (id, canonical_label, family, makes) VALUES ($1,$2,$3,$4)
         ON CONFLICT (id) DO NOTHING`,
        [a.id, a.raw.trim(), a.family, JSON.stringify(a.makes)],
      )
    }

    await pool.query(
      `INSERT INTO product_oil_specs (product_id, sae, acea, api, ilsac, jaso, dexos, oem_approvals, specifications_raw, parsed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
       ON CONFLICT (product_id) DO UPDATE SET
         sae = EXCLUDED.sae, acea = EXCLUDED.acea, api = EXCLUDED.api, ilsac = EXCLUDED.ilsac,
         jaso = EXCLUDED.jaso, dexos = EXCLUDED.dexos, oem_approvals = EXCLUDED.oem_approvals,
         specifications_raw = EXCLUDED.specifications_raw, parsed_at = now()`,
      [
        p.id,
        specs.sae,
        JSON.stringify(specs.acea),
        JSON.stringify(specs.api),
        JSON.stringify(specs.ilsac),
        JSON.stringify(specs.jaso),
        JSON.stringify(specs.dexos),
        JSON.stringify(specs.oemApprovals.map((a) => a.id)),
        raw,
      ],
    )
  }

  console.log(`DONE. ${withSae}/${rows.length} have a parsed SAE grade, ${withOemApprovals}/${rows.length} have at least one OEM approval code.`)
  console.log(`${newCodes.size} distinct OEM approval codes upserted into oem_approval_codes.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
