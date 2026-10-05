// Bulk-promotes 'certain'-confidence pending fitment_suggestions into product_fitment — the same
// two writes /admin/fitment-suggestions/:id/approve does per-row, just looped. Deliberately
// EXCLUDES 'questionable' suggestions: those only matched on a code not scoped to the car's own
// make family (see match_ravenol_fitment.mjs's big OEM_FAMILIES comment — the original reason this
// distinction exists is a real bug where Haval/Mazda/Dodge got matched via unrelated VW/BMW/Porsche
// codes that happened to ride along on a recommended oil's full cert sheet). Those stay pending for
// a human to review in /admin/fitment-suggestions.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(`SELECT id, product_id, make, model FROM fitment_suggestions WHERE status='pending' AND confidence='certain'`)
  console.log(`${rows.length} certain pending suggestions to approve`)

  let inserted = 0
  for (const s of rows) {
    const r = await pool.query(
      `INSERT INTO product_fitment (id, product_id, make, model) VALUES ($1,$2,$3,$4) ON CONFLICT (product_id, make, model) DO NOTHING`,
      [randomUUID(), s.product_id, s.make, s.model || ''],
    )
    if (r.rowCount > 0) inserted++
    await pool.query(`UPDATE fitment_suggestions SET status='approved', reviewed_at=now() WHERE id=$1`, [s.id])
  }
  console.log(`DONE. ${inserted} new product_fitment rows, ${rows.length} suggestions marked approved.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
