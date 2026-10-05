import { describe, it, expect } from 'vitest'
import { shouldAbortImport } from './import_1c_odata.mjs'

// "Ошибка 1С не должна затирать последние корректные цены/остатки" — importing this module at
// all requires server/secrets/onec_odata.txt and server/data/product_photos.json to exist (both
// read at module load time), which is true in this repo/deploy but worth noting for anyone
// copying this test elsewhere.
describe('shouldAbortImport', () => {
  it('aborts when the new count is below the absolute floor, even with no prior run to compare against', () => {
    expect(shouldAbortImport(10, 0)).toBe(true)
  })

  it('aborts when the new count collapses relative to the last known-good run (simulated 1C outage)', () => {
    expect(shouldAbortImport(400, 1175)).toBe(true) // well under half of last good
  })

  it('does not abort a normal, healthy run close to the last known-good count', () => {
    expect(shouldAbortImport(1180, 1175)).toBe(false)
  })

  it('does not abort real, legitimate catalog growth', () => {
    expect(shouldAbortImport(2000, 1175)).toBe(false)
  })
})
