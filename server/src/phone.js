// Mirrors src/utils/format.ts's normalizeRuPhone — keep both in sync. Normalizes to a
// canonical +7XXXXXXXXXX storage form, or returns null if it isn't a valid 10-digit mobile
// number in disguise.
export function normalizeRuPhone(input) {
  const digits = input.replace(/\D/g, '')
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) return `+7${digits.slice(1)}`
  if (digits.length === 10 && digits[0] === '9') return `+7${digits}`
  return null
}
