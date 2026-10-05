// Fixture tests for extractDisplacement (scripts/lib/ravenolParsing.mjs) — written BEFORE
// touching the scraper/reparse, per the fix-this-class-of-bug-properly plan: add the fixture,
// make the test pass, only then re-derive against real data. Run: node scripts/test_extract_displacement.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractDisplacement } from './lib/ravenolParsing.mjs'

const POSITIVE_CASES = [
  ['1.2 T', '1.2'],
  ['1.0T', '1.0'],
  ['0.9TwinAir', '0.9'],
  ['1.3TD', '1.3'],
  ['2.0 TDI', '2.0'],
  // real production examples found while auditing (Audi 100 "E"-suffix modifications, no space)
  ['Audi 100 2.0E 16V quattro', '2.0'],
  ['Audi 100 1.6E', '1.6'],
  ['Fiat Panda 0.9TwinAir 4x4', '0.9'],
]

const NEGATIVE_CASES = [
  ['123 kW', null],
  ['2020', null],
  ['M2C200-C3', null],
  ['год выпуска с 2012 по н.в.', null],
]

for (const [input, expected] of POSITIVE_CASES) {
  test(`extractDisplacement("${input}") → "${expected}"`, () => {
    assert.equal(extractDisplacement(input), expected)
  })
}

for (const [input, expected] of NEGATIVE_CASES) {
  test(`extractDisplacement("${input}") → null (no false positive)`, () => {
    assert.equal(extractDisplacement(input), expected)
  })
}

test('extractDisplacement: known limitation — a model-name decimal ahead of the real displacement wins (documented, not silently auto-applied in reparse)', () => {
  // Real case found during reparse dry-run: "Ariel Atom 3.5R 2.0" — "3.5R" is an edition name, the
  // real engine is 2.0 (Honda K20Z4). This function has no way to know that without a much
  // smarter parser, so it returns the first digit.digit it finds — reparse_ravenol_displacement.mjs
  // treats any row where this disagrees with an existing value as 'changed' and never
  // auto-writes it, exactly because of cases like this one.
  assert.equal(extractDisplacement('Ariel Atom 3.5R 2.0 2WD (257 кВт) (350 л.с.) (K20Z4)'), '3.5')
})

test('extractDisplacement: does not truncate a longer decimal into a fake short one', () => {
  // "1.25" isn't a real displacement in this dataset, but the regex must not silently produce
  // "1.2" from it either — a followed-by-digit case should simply not match.
  assert.equal(extractDisplacement('something 1.25 something'), null)
})

test('extractDisplacement: null/empty input', () => {
  assert.equal(extractDisplacement(null), null)
  assert.equal(extractDisplacement(''), null)
})
