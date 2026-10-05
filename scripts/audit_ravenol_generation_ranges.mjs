// Full-table audit of the effective-year-range fix (computeEffectiveGenerationRanges in
// server/src/vehicleCatalog.js) — read-only, changes nothing. Reports, per nameplate:
// model (RAVENOL's generation slug) | raw_from | raw_to | effective_from | effective_to
// and counts how many previously-"always overlapping" open-ended generations got a real bound.
//
// Nameplate grouping: the free text RAVENOL itself writes between "Масло для <Brand> " and the
// first comma in full_title (e.g. "BMW 1 Series", "Ford E-350") — confirmed by spot-checking real
// data to be a clean, brand-authored nameplate string, NOT a slug-parsing heuristic (a naive
// split_part(model,'-',1) would wrongly merge BMW's whole "seriya-N-..." range under one bucket,
// and wrongly split Ford's "e-150"/"e-350"/"e-450" — genuinely different vehicles — into fake
// "generations" of each other). This is the same signal ravenolVehicleInfo() already relies on
// (it queries full_title ILIKE '%<decoded model name>%'), so the audit and production logic agree.
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import dotenv from 'dotenv'
import pg from 'pg'
import { computeEffectiveGenerationRanges, parseRavenolYearRange } from '../server/src/vehicleCatalog.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

function extractNameplate(fullTitle) {
  const m = fullTitle.match(/^Масло для (.+?),/)
  return m ? m[1].trim() : null
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(`SELECT brand, model, full_title FROM ravenol_fitment_raw`)
  console.log(`Auditing ${rows.length} rows...`)

  const byNameplate = new Map() // "brand||nameplate" -> rows[]
  let noNameplate = 0
  for (const r of rows) {
    const nameplate = extractNameplate(r.full_title)
    if (!nameplate) {
      noNameplate++
      continue
    }
    const key = `${r.brand}||${nameplate}`
    if (!byNameplate.has(key)) byNameplate.set(key, [])
    byNameplate.get(key).push(r)
  }

  let generationsTotal = 0
  let generationsCapped = 0
  let nameplatesWithMultipleGenerations = 0
  const cappedExamples = []

  for (const [key, groupRows] of byNameplate) {
    const [brand, nameplate] = key.split('||')
    const raw = new Map() // model -> {from, to}
    for (const r of groupRows) {
      const range = parseRavenolYearRange(r.full_title)
      if (!range) continue
      const existing = raw.get(r.model)
      if (!existing) raw.set(r.model, { from: range.from, to: range.to })
      else {
        existing.from = Math.min(existing.from, range.from)
        if (existing.to !== null && range.to !== null) existing.to = Math.max(existing.to, range.to)
        else if (range.to === null) existing.to = null
      }
    }
    if (raw.size > 1) nameplatesWithMultipleGenerations++

    const effective = computeEffectiveGenerationRanges(groupRows)
    for (const [model, rawRange] of raw) {
      generationsTotal++
      const eff = effective.get(model)
      const wasCapped = rawRange.to === null && eff.effectiveTo !== null
      if (wasCapped) {
        generationsCapped++
        if (cappedExamples.length < 25) {
          cappedExamples.push({ brand, nameplate, model, rawFrom: rawRange.from, rawTo: 'н.в.', effFrom: eff.effectiveFrom, effTo: eff.effectiveTo })
        }
      }
    }
  }

  console.log(`\nRows with no extractable nameplate (skipped): ${noNameplate}`)
  console.log(`Distinct (brand, nameplate) groups: ${byNameplate.size}`)
  console.log(`Nameplates with more than one RAVENOL generation bucket: ${nameplatesWithMultipleGenerations}`)
  console.log(`Total generation buckets evaluated: ${generationsTotal}`)
  console.log(`Generations whose open-ended ("по н.в.") range got a real effective_to (i.e. WAS wrongly claiming to overlap a later generation): ${generationsCapped}`)
  console.log(`\nSample of capped generations (model | raw_from | raw_to | effective_from | effective_to):`)
  for (const c of cappedExamples) {
    console.log(`  [${c.brand}] ${c.nameplate} / ${c.model}: ${c.rawFrom}–${c.rawTo}  →  ${c.effFrom}–${c.effTo}`)
  }
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
