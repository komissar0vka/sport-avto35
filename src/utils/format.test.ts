import { describe, it, expect } from 'vitest'
import { normalizeRuPhone, formatPrice, formatMileage, formatPhoneRu } from './format'
import { normalizeRuPhone as normalizeRuPhoneServer } from '../../server/src/phone.js'

describe('normalizeRuPhone', () => {
  const cases: [string, string | null][] = [
    ['+7 900 123-45-67', '+79001234567'],
    ['8(900)123-45-67', '+79001234567'],
    ['79001234567', '+79001234567'],
    ['9001234567', '+79001234567'], // bare 10-digit mobile, no trunk prefix
    ['123', null], // too short
    ['+1 900 123 4567', null], // 11 digits but wrong country code (starts with 1, not 7/8)
    ['8111234567', null], // 10 digits but doesn't start with 9 (not a mobile number)
  ]

  it.each(cases)('normalizes %s -> %s', (input, expected) => {
    expect(normalizeRuPhone(input)).toBe(expected)
  })

  // The frontend copy has an explicit "keep both in sync" comment on it (server/src/phone.js
  // carries the mirror-image comment) - this test fails the moment either file changes without
  // the other, which a plain code comment can't enforce on its own.
  it('stays in sync with the server-side copy (server/src/phone.js)', () => {
    for (const [input] of cases) {
      expect(normalizeRuPhoneServer(input)).toBe(normalizeRuPhone(input))
    }
  })
})

describe('formatPrice', () => {
  it('adds the ruble sign and thousands separators', () => {
    // ru-RU's Intl separator is a non-breaking space, not a plain space - build the expected
    // string via the same toLocaleString call rather than hardcoding that character.
    const expected = (1500).toLocaleString('ru-RU') + ' ₽'
    expect(formatPrice(1500)).toBe(expected)
  })
  it('handles zero', () => {
    expect(formatPrice(0)).toBe('0 ₽')
  })
})

describe('formatMileage', () => {
  it('adds thousands separators and the km suffix', () => {
    const expected = (123456).toLocaleString('ru-RU') + ' км'
    expect(formatMileage(123456)).toBe(expected)
  })
})

describe('formatPhoneRu', () => {
  it('strips the +7 storage prefix down to the bare 10-digit subscriber number', () => {
    expect(formatPhoneRu('+79001234567')).toBe('9001234567')
  })
  it('falls back to the original string if it cannot extract 10 digits', () => {
    expect(formatPhoneRu('n/a')).toBe('n/a')
  })
})
