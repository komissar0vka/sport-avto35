// One-off: tags genuine OEM-branded fluids (product.brand IS the car make — e.g. a product
// literally sold as "Масло моторное TOYOTA ..." with brand='TOYOTA') against product_fitment.
// This is NOT a guess or an approval-code inference — it's definitionally grounded (the fluid is
// the manufacturer's own genuine product for that make), same safety bar as everything else
// already in product_fitment. Ford is deliberately excluded (see project-sportavto35-vin-search
// memory / this session: Ford's genuine-oil lines aren't spec-uniform across engines either,
// same risk that got all Ford fitment pulled from the site already — needs the user's call, not
// silently reinstated via this OEM-brand path).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: '/root/sport-avto35/server/.env', quiet: true })

const BRAND_TO_MAKES = {
  HONDA: ['Honda'],
  TOYOTA: ['Toyota'],
  NISSAN: ['Nissan'],
  MAZDA: ['Mazda'],
  Mitsubishi: ['Mitsubishi'],
  SUBARU: ['Subaru'],
  'HYUNDAI / KIA': ['Hyundai', 'Kia'],
  BMW: ['BMW'],
  Chrysler: ['Chrysler'],
  'General Motors': ['Chevrolet', 'Opel'],
  'LAND ROVER': ['Land Rover'],
  'Mercedes-Benz': ['Mercedes-Benz'],
  SUZUKI: ['Suzuki'],
  VAG: ['Volkswagen', 'Audi', 'Skoda', 'SEAT'],
  VOLVO: ['Volvo'],
}

// IDEMITSU is third-party but these two specific SKUs explicitly name the OEM spec they replace
// right in the title ("Toyota Type WS" / "Honda ATF Z-1") — same evidence tier as the
// Castrol/Shell WSS-code titles already trusted elsewhere in product_fitment.
const TITLE_OVERRIDES = [
  { match: /idemitsu.*toyota type ws/i, makes: ['Toyota'] },
  { match: /idemitsu.*honda atf z-1/i, makes: ['Honda'] },
]

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(
    `SELECT id, brand, title FROM products WHERE source='1c' AND title ILIKE '%масло%'
     AND NOT EXISTS (SELECT 1 FROM product_fitment f WHERE f.product_id = products.id)`,
  )

  let inserted = 0
  let skippedFord = 0
  const untouched = []

  for (const p of rows) {
    let makes = BRAND_TO_MAKES[p.brand]
    if (!makes) {
      const override = TITLE_OVERRIDES.find((o) => o.match.test(p.title))
      makes = override?.makes
    }
    if (p.brand === 'FORD') {
      skippedFord++
      continue
    }
    if (!makes) {
      untouched.push(`${p.brand} | ${p.title}`)
      continue
    }
    for (const make of makes) {
      const r = await pool.query(
        `INSERT INTO product_fitment (id, product_id, make, model) VALUES ($1, $2, $3, '')
         ON CONFLICT (product_id, make, model) DO NOTHING`,
        [randomUUID(), p.id, make],
      )
      if (r.rowCount > 0) inserted++
    }
  }

  console.log(`Inserted ${inserted} product_fitment rows.`)
  console.log(`Skipped ${skippedFord} genuine-Ford products (excluded on purpose).`)
  console.log(`${untouched.length} untouched (brand not in map, no title override):`)
  for (const u of untouched.slice(0, 60)) console.log('  ' + u)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
