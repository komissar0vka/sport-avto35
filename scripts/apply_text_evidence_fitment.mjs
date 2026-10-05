// One-off, hand-reviewed pass: our own products' 1C descriptions (copied from real manufacturer
// datasheets) frequently name compatible car makes directly in plain text — "Рекомендации: Honda,
// Subaru, Toyota с бензиновыми двигателями", "Поставляется на конвейеры Hyundai и Kia для
// использования в качестве заводской заливки", or literal per-make OEM part-number cross-reference
// tables (e.g. RAVENOL MTF-2: "Honda MTF-7289;; Toyota 08885-00705;; Nissan KE91699932R..."). This
// is real, manufacturer-stated evidence — same tier as the approval-code matching already trusted
// elsewhere in product_fitment — but match_ravenol_fitment.mjs's OEM_FAMILIES regex only recognizes
// European proprietary code shapes (VW 5xx.xx, MB-Approval, BMW LL-xx...) and has no way to catch
// plain-language make lists, which is why Toyota/Honda/Nissan/etc. genuine-fit oils were showing
// zero matches even when the evidence was sitting right there in our own DB.
//
// Every entry below was read by hand against the actual product description before being added —
// deliberately excludes motorsport products (MOTUL 300V Factory/Racing lines mention race teams
// like "NISMO NISSAN"/"SUBARU WRT", not road-car compatibility) and marine outboard-engine oils
// (MOTUL Outboard/Translube mention HONDA/SUZUKI/YAMAHA as outboard-motor makers, irrelevant to a
// car-parts fitment feature) that would otherwise have matched the same brand-name regex. Ford is
// deliberately excluded everywhere here too, consistent with the site-wide Ford fitment removal
// (see project memory) — its multiple non-interchangeable WSS spec generations make a make-level
// tag unsafe regardless of which product mentions it.
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

dotenv.config({ path: '/root/sport-avto35/server/.env', quiet: true })

const ENTRIES = [
  { match: /ZIC X7 LS 10W-40/i, makes: ['Hyundai', 'Kia'] },
  { match: /ZIC X7 LS 5W-30/i, makes: ['Hyundai', 'Kia'] },
  { match: /ZIC X7 5W-40/i, makes: ['Hyundai', 'Kia'] },
  { match: /ZIC A Plus 10W-40/i, makes: ['Hyundai', 'Kia'] },
  { match: /ZIC G-FT 75W-85/i, makes: ['Hyundai', 'Kia'] },
  { match: /ZIC ATF SP-3/i, makes: ['Hyundai', 'Kia', 'Mitsubishi'] },
  { match: /ZIC ATF MULTI/i, makes: ['Toyota', 'Honda', 'Nissan', 'Mitsubishi', 'Mazda', 'Subaru', 'Hyundai', 'Kia'] },
  { match: /MOTUL 8100 ECO-CLEAN\+ 5W-30/i, makes: ['Mazda'] },
  { match: /MOTUL 8100 ECO-LITE 0W-20/i, makes: ['Honda', 'Mazda', 'Subaru'] },
  { match: /MOTUL 8100 ECO-LITE 5W-30/i, makes: ['Honda', 'Subaru', 'Toyota'] },
  { match: /MOTUL ATF VI\b/i, makes: ['Honda', 'Hyundai', 'Kia', 'Mitsubishi', 'Nissan', 'Toyota', 'Opel', 'Chevrolet', 'Chrysler'] },
  { match: /MOTUL MULTI DCTF/i, makes: ['Peugeot', 'Citroen', 'Renault', 'Nissan'] },
  { match: /Total Quartz INEO ECS 5W-30/i, makes: ['Toyota'] },
  { match: /Liqui Moly Top Tec ATF 1200/i, makes: ['Toyota', 'Nissan', 'Kia', 'Mitsubishi', 'Hyundai', 'Mazda', 'Honda'] },
  { match: /Liqui Moly Top Tec 4500 5W-30/i, makes: ['Mazda', 'Mitsubishi'] },
  { match: /Elf Tranself NFP 75W-80/i, makes: ['Nissan', 'Renault'] },
  { match: /KIXX ATF Multi/i, makes: ['Chevrolet', 'Toyota', 'Hyundai', 'Suzuki', 'Kia', 'Mazda', 'Mitsubishi'] },
  { match: /RAVENOL VSG 75W-90/i, makes: ['Mazda', 'Toyota'] },
  { match: /RAVENOL ATF CVTF NS3\/J4/i, makes: ['Nissan', 'Mitsubishi'] },
  { match: /RAVENOL MTF-2 75W-80/i, makes: ['Mercedes-Benz', 'Honda', 'Chevrolet', 'Land Rover', 'Toyota', 'Nissan', 'Volvo', 'Mitsubishi', 'Subaru', 'Volkswagen'] },
  { match: /RAVENOL MTF-3 75W\b/i, makes: ['Volvo', 'Toyota', 'Volkswagen'] },
  { match: /RAVENOL MTF-1 75W-85/i, makes: ['Chevrolet', 'Nissan', 'Mitsubishi', 'Toyota', 'Mercedes-Benz', 'Hyundai', 'Kia'] },
  { match: /RAVENOL PSF Fluid/i, makes: ['Honda', 'Toyota', 'Hyundai', 'Kia', 'Nissan', 'Subaru', 'Mazda'] },
  { match: /IDEMITSU ATF \(синт\)/i, makes: ['Toyota', 'Nissan', 'Honda', 'Mazda', 'Subaru', 'Suzuki', 'Kia', 'Hyundai', 'Mitsubishi', 'Volkswagen'] },
  { match: /Chevron ATF Multi-Vehicle/i, makes: ['Acura', 'BMW', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Kia', 'Land Rover', 'Lexus', 'Mazda', 'Mitsubishi', 'Nissan', 'Subaru', 'Suzuki', 'Toyota', 'Volkswagen', 'Volvo'] },
  { match: /Castrol Syntrax Limited Slip 75W-140/i, makes: ['BMW', 'Nissan'] },
  { match: /Castrol Transmax Z 75W-80/i, makes: ['Honda', 'Toyota', 'Nissan', 'Mitsubishi'] },
]

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(`SELECT id, title FROM products WHERE source='1c' AND title ILIKE '%масло%'`)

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
