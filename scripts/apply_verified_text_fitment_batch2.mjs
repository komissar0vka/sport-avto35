// Second hand-reviewed text-evidence pass (see apply_text_evidence_fitment.mjs for the first).
// Every entry below was verified against the product's OWN full description before being added —
// several near-misses were caught and deliberately excluded:
//   - MOTUL 300 V POWER 5W-40: "SUBARU WRT" is a RACE TEAM sponsorship credit on a racing-only
//     oil, not a road-car compatibility claim.
//   - MOTUL 90 PA: text literally says "для мостов с автоблокировкой BMW используйте [a DIFFERENT
//     product]" — a negation naming BMW to say "not this one", not an endorsement.
//   - RAVENOL ATF 6HP/8HP Fluid: describes a ZF transmission MODEL series shared across many
//     brands (BMW/Audi/Jaguar/Chrysler/...); the only brand-specific text found is an EXCLUSION
//     ("for this one Audi W12 config, use the genuine VW fluid instead, not this").
//   - Chevron ATF DEXRON-III / KIXX ATF DX-III / ZIC ATF 2 / Mobil ATF 320: only reference spec
//     NAMES (Dexron/Mercon/Allison), which are fluid specifications, not brand compatibility
//     claims, and Mobil ATF 320 explicitly says "для большинства легковых и грузовых автомобилей"
//     (works in most cars) — deliberately generic, not grounds for a specific-make tag.
//   - Shell Spirax S3 G: truck/commercial-gearbox oriented (MAN/ZF/Isuzu-diesel context), not
//     matched to our passenger-car catalog.
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

dotenv.config({ path: '/root/sport-avto35/server/.env', quiet: true })

const ENTRIES = [
  { match: /Castrol Magnatec 5W-40 А3\/В4/i, makes: ['Volkswagen', 'Mercedes-Benz'] },
  { match: /Elf Tranself NFJ 75W-80/i, makes: ['Renault'] },
  { match: /Elf RENAULTMATIC D2/i, makes: ['Renault'] },
  { match: /Elf RENAULTMATIC D3/i, makes: ['Renault'] },
  { match: /KIXX G1 10W-40/i, makes: ['Chrysler'] },
  { match: /KIXX G1 NEO 0W-30/i, makes: ['Chrysler'] },
  { match: /Liqui Moly Hypoid-Getriebeoil LS 85W-90/i, makes: ['Volvo'] },
  { match: /Liqui Moly Top Tec ATF 1100/i, makes: ['Mercedes-Benz'] },
  { match: /MOTUL MOTYLGEAR 75W-80/i, makes: ['Peugeot', 'Citroen'] },
  { match: /MOTUL SPECIFIC 5W-30.*Ford 913 D/i, makes: ['Jaguar', 'Land Rover', 'Rover'] },
  { match: /RAVENOL LSG 5W-30/i, makes: ['Chevrolet', 'Opel', 'Saab', 'Hummer', 'Cadillac', 'Saturn', 'GMC'] },
  { match: /ZIC X7 DIESEL 5W-30/i, makes: ['Volvo', 'Mercedes-Benz'] },
  { match: /SHELL SPIRAX S4 G 75W-90/i, makes: ['Volkswagen'] },
  { match: /SHELL SPIRAX S5 ATE 75W-90/i, makes: ['Ferrari', 'Porsche'] },
  { match: /Castrol EDGE Professional A5-T 0W-30 \(Volvo\)/i, makes: ['Volvo'] },
  { match: /Castrol EDGE Professional A5-Т 5W-30 \(Jaguar\+Land Rover\)/i, makes: ['Jaguar', 'Land Rover'] },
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
