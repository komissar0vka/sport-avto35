// Fourth hand-reviewed text-evidence pass, same discipline. Notable: SHELL ULTRA PROFESSIONAL AF
// 5W-30's Jaguar Land Rover claim ("STJLR.03.5003") is plain text, not a coded OEM approval — it
// was invisible to both the OEM-code matcher AND the earlier oem_approvals-only review (which only
// ever found the Ford codes on this product and correctly skipped it) purely because Jaguar Land
// Rover's own spec number doesn't match any of our recognized code shapes. Real gap this batch
// happened to close, not a contradiction of the earlier "only Ford codes" finding.
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

dotenv.config({ path: '/root/sport-avto35/server/.env', quiet: true })

const ENTRIES = [
  { match: /Люкс синтетическое 5W-30/i, makes: ['Renault'] },
  { match: /Castrol Syntrax Longlife 75W-90/i, makes: ['BMW'] },
  { match: /KIXX G 10W-40 SN\/CF, A3\/B4\/C3/i, makes: ['Chrysler'] },
  { match: /MOTUL 8100 X-clean FE 5W-30 SN\/CF, C2\/C3/i, makes: ['Peugeot', 'Citroen'] },
  { match: /MOTUL MULTI ATF/i, makes: ['Chrysler', 'Mercedes-Benz'] },
  { match: /MOTUL SPECIFIC 5W-30.*SM\/CF, C3, 229\.52/i, makes: ['Opel', 'Saab'] },
  { match: /SHELL ULTRA PROFESSIONAL AF 5W-30/i, makes: ['Jaguar', 'Land Rover'] },
]

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(
    `SELECT id, title FROM products WHERE source='1c' AND title ILIKE '%масло%'
     AND NOT EXISTS (SELECT 1 FROM product_fitment f WHERE f.product_id = products.id)`,
  )

  let inserted = 0
  let touchedProducts = 0
  for (const p of rows) {
    const entry = ENTRIES.find((e) => e.match.test(p.title))
    if (!entry) continue
    touchedProducts++
    for (const make of entry.makes) {
      const r = await pool.query(
        `INSERT INTO product_fitment (id, product_id, make, model) VALUES ($1, $2, $3, '')
         ON CONFLICT (product_id, make, model) DO NOTHING`,
        [randomUUID(), p.id, make],
      )
      if (r.rowCount > 0) inserted++
    }
  }
  console.log(`Matched ${touchedProducts} products, inserted ${inserted} product_fitment rows.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
