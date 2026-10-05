// Tests for computeEffectiveGenerationRanges / parseRavenolYearRange (server/src/vehicleCatalog.js)
// — the fix for the real production bug where RAVENOL's "по н.в." (open-ended) year ranges made
// every superseded generation of a model (e.g. Opel Mokka J13, replaced by X in 2016, replaced by
// II in 2019) look like it was still current, so /vin-search could mix a 2020 car's data with the
// long-discontinued 2012 generation's chassis code. See project-sportavto35-vin-search memory.
//
// Pure-function tests only — no DB — using synthetic rows shaped exactly like real
// ravenol_fitment_raw data (confirmed live: all 27,087 rows say "по н.в.", zero have an explicit
// end year, so the open-ended case here is the realistic one, not an edge case).
//
// Run: node scripts/test_ravenol_year_ranges.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeEffectiveGenerationRanges, parseRavenolYearRange } from '../server/src/vehicleCatalog.js'

function mokkaRow(model, fromYear, extra = '') {
  return { model, full_title: `Масло для Opel Mokka, ${extra} (год выпуска с ${fromYear} по н.в.)` }
}

// Three real Mokka generations, each with a couple of modifications at slightly different years
// within the SAME generation (like the real data: J13 has rows starting 2012, 2014, AND 2015 —
// those are later-added engine variants, not new generations, and must NOT cap each other).
const MOKKA_ROWS = [
  mokkaRow('mokka-j13', 2012, '1.6 2WD'),
  mokkaRow('mokka-j13', 2014, '1.6 CDTI 4WD'),
  mokkaRow('mokka-j13', 2015, '1.6 CDTI 2WD'),
  mokkaRow('mokka-x', 2016, '1.6 2WD'),
  mokkaRow('mokka-x', 2016, '1.6 CDTI 4WD'),
  mokkaRow('mokka-ii-b-p2qo', 2019, '1.2 T 2WD'),
  mokkaRow('mokka-ii-b-p2qo', 2020, 'EV 50kWh 2WD'),
  mokkaRow('mokka-ii-b-p2qo', 2021, '1.2 T 2WD'),
]

test('parseRavenolYearRange: open-ended range has to=null, not a defaulted year', () => {
  const r = parseRavenolYearRange('... (год выпуска с 2012 по н.в.)')
  assert.deepEqual(r, { from: 2012, to: null })
})

test('parseRavenolYearRange: explicit end year is parsed as-is', () => {
  const r = parseRavenolYearRange('... (год выпуска с 2012 по 2016)')
  assert.deepEqual(r, { from: 2012, to: 2016 })
})

test('computeEffectiveGenerationRanges: Mokka J13 gets capped by X, X gets capped by II, II stays open', () => {
  const eff = computeEffectiveGenerationRanges(MOKKA_ROWS)
  assert.deepEqual(eff.get('mokka-j13'), { effectiveFrom: 2012, effectiveTo: 2015 })
  assert.deepEqual(eff.get('mokka-x'), { effectiveFrom: 2016, effectiveTo: 2018 })
  assert.deepEqual(eff.get('mokka-ii-b-p2qo'), { effectiveFrom: 2019, effectiveTo: null })
})

test('computeEffectiveGenerationRanges: later rows WITHIN the same generation do not cap it', () => {
  // J13's own 2014/2015 rows must not truncate its own 2012 start to 2013.
  const eff = computeEffectiveGenerationRanges(MOKKA_ROWS)
  const j13 = eff.get('mokka-j13')
  assert.equal(j13.effectiveFrom, 2012)
  assert.ok(j13.effectiveTo >= 2015, `expected J13 to stay open through its own 2015 row, got effectiveTo=${j13.effectiveTo}`)
})

test('computeEffectiveGenerationRanges: near-duplicate generation slugs (1-year gap) do not cap each other', () => {
  // Real case found in production data: Audi TT's FV-chassis generation is split across 4
  // different RAVENOL model slugs by body style/trim, starting within a year of each other
  // (2014/2014/2014/2015) — none of these should cap another down to a near-zero window. The
  // genuinely earlier mk2 generation (2006) SHOULD still get capped once a real gap appears.
  const rows = [
    mokkaRow('tt-tts-tt-rs-8j3', 2006, 'mk2'),
    mokkaRow('tt-tts-tt-rs-roadster-fv9', 2014, 'fv roadster'),
    mokkaRow('tt-tts-ttrs-fv3-fvp', 2014, 'fv coupe'),
    mokkaRow('tt-tts-ttrs-roadster-fv9-fvr', 2014, 'fv roadster 2'),
    mokkaRow('tt-tt-roadster-8s-fv', 2015, 'fv roadster 3'),
  ]
  const eff = computeEffectiveGenerationRanges(rows)
  assert.equal(eff.get('tt-tts-tt-rs-8j3').effectiveTo, 2013, 'mk2 should be capped once a real (>=2yr) gap appears')
  for (const model of ['tt-tts-tt-rs-roadster-fv9', 'tt-tts-ttrs-fv3-fvp', 'tt-tts-ttrs-roadster-fv9-fvr', 'tt-tt-roadster-8s-fv']) {
    assert.equal(eff.get(model).effectiveTo, null, `${model} is within 1yr of siblings and must stay open, not get a near-zero window`)
  }
})

test('computeEffectiveGenerationRanges: tie on start year — neither generation caps the other, no to < from', () => {
  const rows = [mokkaRow('gen-a', 2016, 'variant A'), mokkaRow('gen-b', 2016, 'variant B')]
  const eff = computeEffectiveGenerationRanges(rows)
  const a = eff.get('gen-a')
  const b = eff.get('gen-b')
  assert.equal(a.effectiveFrom, 2016)
  assert.equal(b.effectiveFrom, 2016)
  assert.equal(a.effectiveTo, null, 'a tie must not produce a cap (strictly-greater-only rule)')
  assert.equal(b.effectiveTo, null, 'a tie must not produce a cap (strictly-greater-only rule)')
  for (const gen of [a, b]) {
    if (gen.effectiveTo !== null) assert.ok(gen.effectiveTo >= gen.effectiveFrom, 'effectiveTo must never be < effectiveFrom')
  }
})

// End-to-end: given a decoded year, which generation would /vin-search actually pick? Mirrors the
// selection logic in ravenolVehicleInfo() (year >= effectiveFrom && (effectiveTo===null || year <= effectiveTo)).
function pickGeneration(rows, year) {
  const eff = computeEffectiveGenerationRanges(rows)
  const matches = rows
    .map((r) => r.model)
    .filter((model, i, arr) => arr.indexOf(model) === i)
    .filter((model) => {
      const e = eff.get(model)
      return e && year >= e.effectiveFrom && (e.effectiveTo === null || year <= e.effectiveTo)
    })
  assert.equal(matches.length, 1, `expected exactly one matching generation for year ${year}, got: ${JSON.stringify(matches)}`)
  return matches[0]
}

const YEAR_TO_GENERATION = {
  2013: 'mokka-j13',
  2015: 'mokka-j13',
  2016: 'mokka-x',
  2018: 'mokka-x',
  2019: 'mokka-ii-b-p2qo',
  2020: 'mokka-ii-b-p2qo',
  2026: 'mokka-ii-b-p2qo',
}
for (const [year, expected] of Object.entries(YEAR_TO_GENERATION)) {
  test(`year ${year} resolves to exactly one generation: ${expected}`, () => {
    assert.equal(pickGeneration(MOKKA_ROWS, Number(year)), expected)
  })
}
