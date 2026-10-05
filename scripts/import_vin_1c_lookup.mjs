// Imports the business's own real customer-vehicle VIN table, exported from 1C, into
// `vin_lookup_1c` — a first-party VIN -> make/model/year source that's more authoritative than
// any external decoder (NHTSA, vin-01.ru) for exactly this business's real customer fleet.
// See project-sportavto35-vin-search memory for how this fits alongside the other decode
// sources. Wired into decodeVin() in vehicleCatalog.js as the FIRST lookup (checked before
// NHTSA), since a known real customer's own VIN should always win over guessing.
//
// Source file: dropped by the user at /root/s1cki/vin/<name>.xlsx (path/filename may change on
// re-export from 1C — this script takes the path as an argv, defaulting to the one seen
// 2026-08-19). Columns (Russian headers, order matters, no header-name matching done):
// Наименование авто, Марка авто, VIN, Год выпуска, Гос номер.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'
import XLSX from 'xlsx'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const SOURCE_FILE = process.argv[2] || '/root/s1cki/vin/vin1c19082026.xlsx'

// Extracts a clean model string from 1C's combined "MAKE Model Generation (codes) years" text,
// e.g. "MITSUBISHI Pajero IV (V8 W, V9 W) 2006 - наст. время" -> "Pajero IV". Cuts at the first
// "(" (generation/chassis codes) or a standalone 4-digit year, whichever comes first.
function extractModel(fullNameRaw, makeRaw) {
  if (!fullNameRaw) return null
  const fullName = String(fullNameRaw)
  let rest = fullName.startsWith(makeRaw) ? fullName.slice(makeRaw.length).trim() : fullName
  const parenIdx = rest.indexOf('(')
  const yearIdx = rest.search(/\b(19|20)\d{2}\b/)
  const cutIdx = [parenIdx, yearIdx].filter((i) => i >= 0).sort((a, b) => a - b)[0]
  if (cutIdx !== undefined) rest = rest.slice(0, cutIdx)
  return rest.trim() || null
}

async function main() {
  console.log(`Reading ${SOURCE_FILE}...`)
  const wb = XLSX.readFile(SOURCE_FILE)
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null })
  console.log(`${rows.length - 1} data rows (excluding header)`)

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  // Resolve 1C's uppercase make strings ("MITSUBISHI") against our own catalog's proper casing
  // ("Mitsubishi") so decodeVin() output is consistent with every other source (NHTSA, vin-01.ru,
  // WMI table) and with what the makes dropdown / fitment matching expects.
  const makesRes = await fetch('https://api.cars-base.ru/full').then((r) => r.json())
  const catalogMakes = new Map()
  for (const mark of makesRes.data ?? []) {
    const name = mark.name?.trim()
    if (name) catalogMakes.set(name.toLowerCase(), name)
  }
  // 1C's own make spellings that don't match cars-base.ru's catalog names directly — found by
  // inspecting which values didn't resolve after a first import pass. "vaz" alone is 2268 of the
  // 28k real rows (the old Soviet plant name for Lada, same alias handled in vin01Fallback in
  // vehicleCatalog.js) — by far the highest-value fix here, since it's exactly the domestic-brand
  // gap nothing else in this project could close. Long tail of messier values (trailing spaces,
  // model names landing in the make column, "FORD FOCUS" concatenated, bare numbers like "5"/"6"
  // for Mazda) is NOT hand-fixed here — 41k real spreadsheet rows will have noise, and an
  // unresolved make still gets stored as-is (just won't exact-match fitment's make casing), which
  // is a fine degradation rather than a reason to hand-tune every variant.
  //
  // "Lada (ВАЗ)", not plain "Lada" — cars-base.ru's real catalog entry has the parenthetical
  // suffix (confirmed live 2026-08-21). Aliasing to plain "Lada" here silently zeroed out every
  // fitment match attempt against this table for as long as it existed, with no error anywhere —
  // see wmiTable.js's XTA comment for the full story.
  const MAKE_ALIASES = {
    vaz: 'Lada (ВАЗ)',
    mercedes: 'Mercedes-Benz',
    'ford usa': 'Ford',
  }

  let imported = 0
  let skippedNoVin = 0
  let skippedBadVin = 0

  for (let i = 1; i < rows.length; i++) {
    // NB: the header row claims col0="Наименование авто" (full name), col1="Марка авто" (make)
    // — but every actual data row has it the other way around (col0 is the bare brand like
    // "RENAULT", col1 is the full "RENAULT Sandero II (5S) 2014 - наст. время" description).
    // Trust the data shape, not the header labels — confirmed by inspecting real sample rows
    // before writing this, not assumed from the header text.
    const [makeRaw, fullNameRaw, vin, year, plate] = rows[i]
    if (!vin || typeof vin !== 'string' || vin.trim().length < 11) {
      if (!vin) skippedNoVin++
      else skippedBadVin++
      continue
    }
    const cleanVin = vin.trim().toUpperCase()
    // Make is sometimes empty even though the full-name column has at least the bare brand (a
    // row with no model/generation detail yet) — fall back to that rather than losing the make.
    const makeSource = makeRaw ?? fullNameRaw
    const makeKey = makeSource ? String(makeSource).trim().toLowerCase() : null
    const make = makeKey ? (MAKE_ALIASES[makeKey] ?? catalogMakes.get(makeKey) ?? String(makeSource).trim()) : null
    const model = extractModel(fullNameRaw, makeRaw ? String(makeRaw) : '')

    await pool.query(
      `INSERT INTO vin_lookup_1c (vin, make_raw, make, model, full_name, year, plate)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (vin) DO UPDATE SET make_raw=$2, make=$3, model=$4, full_name=$5, year=$6, plate=$7, imported_at=now()`,
      [cleanVin, makeRaw ? String(makeRaw) : null, make, model, fullNameRaw ?? null, typeof year === 'number' ? year : null, plate ?? null],
    )
    imported++
  }

  console.log(`\nDONE. imported=${imported} skipped_no_vin=${skippedNoVin} skipped_bad_vin=${skippedBadVin}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
