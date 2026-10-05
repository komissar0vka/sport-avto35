// Third hand-reviewed text-evidence pass. Same discipline as batch 1/2 — every entry verified
// against the product's own description. Notable exclusions this round, all genuinely truck/
// mixed-fleet-oriented despite matching a passenger-make regex:
//   - Liqui Moly Hypoid-Getriebeoil TDL: "Volvo 97310 (Achsen)" sits alongside DAF/Scania/MAN in
//     a "Total Drive Line ... для смешенного парка автотранспорта" (mixed commercial fleet) text —
//     Volvo TRUCKS axle spec, not passenger Volvo.
//   - Liqui Moly Hochleistungs-Getriebeoil 75W-80: "Renault LKW" (LKW = German for truck) alongside
//     DAF/MAN — commercial only.
//   - Авангард 10W-40 CF-4/SG: explicitly "грузовых автомобилей, автобусов, ... катеров и яхт" —
//     heavy truck/bus/marine, the "Volvo" match was Volvo's heavy-duty diesel spec (VDS), not cars.
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

dotenv.config({ path: '/root/sport-avto35/server/.env', quiet: true })

const ENTRIES = [
  { match: /Castrol EDGE Professional C1 5W-30.*Jaguar\+Land Rover/i, makes: ['Jaguar', 'Land Rover'] },
  { match: /CASTROL EDGE SUPERCAR 10W-60/i, makes: ['Aston Martin', 'Ferrari', 'Audi', 'Bugatti', 'Koenigsegg', 'BMW'] },
  { match: /LIQUI MOLY SYNTHOIL HIGT TECH 5W-30/i, makes: ['BMW', 'Mercedes-Benz', 'Volkswagen', 'Opel', 'Chevrolet'] },
  { match: /Liqui Moly Top Tec 4400 5W-30/i, makes: ['Renault'] },
  { match: /Mobil Super 3000 FORMULA LD 0W-30/i, makes: ['Volkswagen', 'Audi'] },
  { match: /MOTUL 8100 ECO-CLEAN 5W-30/i, makes: ['Peugeot', 'Citroen', 'Renault'] },
  { match: /MOTUL 8100 X-clean FE 5W-30 SN\/CF, C2\/C3, Dexos2/i, makes: ['Peugeot', 'Citroen'] },
  { match: /MOTUL Multi HF/i, makes: ['Volkswagen', 'BMW', 'Porsche', 'Mercedes-Benz', 'Opel', 'Volvo'] },
  { match: /MOTUL SPECIFIC 5W-30.*SM\/CF, C3, Dexos2/i, makes: ['Opel', 'Saab'] },
  { match: /RAVENOL TSG 75W-90/i, makes: ['Opel', 'Volkswagen'] },
  { match: /SELENIA Urania Daily LD7/i, makes: ['Iveco'] },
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
