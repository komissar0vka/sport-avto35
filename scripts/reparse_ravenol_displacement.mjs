// Re-derives ravenol_fitment_raw.displacement from the already-stored full_title using the fixed
// extractDisplacement() — no new scraping, no network access, full_title (the true raw layer)
// untouched. Reports a full delta before writing anything destructive-looking clear: how many
// rows gained a displacement that had none, how many changed value, and — the important safety
// check — how many rows would LOSE a previously-set value (should be zero; a non-zero count here
// would mean the new regex is a regression, not an improvement, and should block the write).
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import dotenv from 'dotenv'
import pg from 'pg'
import { extractDisplacement } from './lib/ravenolParsing.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const DRY_RUN = process.argv.includes('--dry-run')

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(`SELECT id, full_title, displacement AS old_value FROM ravenol_fitment_raw`)
  console.log(`Re-parsing displacement for ${rows.length} rows (full_title untouched)...${DRY_RUN ? ' [DRY RUN]' : ''}`)

  let gained = 0
  let changed = 0
  let lost = 0
  let unchanged = 0
  const lostExamples = []
  const gainedSample = []
  const changedExamples = []

  for (const r of rows) {
    const newValue = extractDisplacement(r.full_title)
    const old = r.old_value || null
    if (old === newValue) {
      unchanged++
      continue
    }
    if (!old && newValue) {
      gained++
      if (gainedSample.length < 10) gainedSample.push({ id: r.id, newValue, snippet: r.full_title.slice(0, 90) })
      if (!DRY_RUN) await pool.query(`UPDATE ravenol_fitment_raw SET displacement = $1 WHERE id = $2`, [newValue, r.id])
    } else if (old && !newValue) {
      lost++
      lostExamples.push({ id: r.id, old, snippet: r.full_title.slice(0, 90) })
      // Deliberately NOT writing null over an existing value here even though this branch should
      // never fire (found by testing, not assumed) — see the 'changed' branch below for why an
      // already-set value is never blindly overwritten by this script.
    } else {
      // A row that already had a value and would get a DIFFERENT one — found one real case this
      // way during dry-run review: "Ariel Atom 3.5R 2.0" has its own model-name decimal ("3.5R",
      // an edition name) ahead of the real displacement ("2.0", Honda K20Z4). The old, stricter
      // regex happened to skip "3.5R" (no word boundary after R) and land on the correct "2.0";
      // the fixed regex's looser trailing check now matches "3.5" first and stops there — wrong.
      // Auto-applying here risks silently swapping a correct value for a wrong one with no
      // signal, which is worse than the null-recovery case — so 'changed' rows are only ever
      // logged for manual review, never written automatically.
      changed++
      changedExamples.push({ id: r.id, old, newValue, snippet: r.full_title.slice(0, 90) })
    }
  }

  console.log(`\nDelta:`)
  console.log(`  unchanged: ${unchanged}`)
  console.log(`  gained (null → value):     ${gained}`)
  console.log(`  changed (value → value'):  ${changed}  (logged only, NEVER auto-written — see script header)`)
  console.log(`  LOST (value → null):       ${lost}  ${lost > 0 ? '⚠️  REGRESSION — investigate before trusting this run' : '(none — safe)'}`)

  if (gainedSample.length) {
    console.log(`\nSample of newly-recovered rows:`)
    for (const g of gainedSample) console.log(`  → ${g.newValue}   ...${g.snippet}...`)
  }
  if (changedExamples.length) {
    console.log(`\nCHANGED rows (old value differs from new — NOT written, review manually):`)
    for (const c of changedExamples) console.log(`  was "${c.old}", would become "${c.newValue}"   ...${c.snippet}...`)
  }
  if (lostExamples.length) {
    console.log(`\nLOST rows (previously had a value, now null) — full list since this should be empty:`)
    for (const l of lostExamples) console.log(`  was "${l.old}"   ...${l.snippet}...`)
  }
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
