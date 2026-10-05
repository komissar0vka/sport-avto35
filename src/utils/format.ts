export function formatPrice(amount: number): string {
  return `${amount.toLocaleString('ru-RU')} ₽`
}

export function formatDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatMileage(km: number): string {
  return `${km.toLocaleString('ru-RU')} км`
}

// Normalizes a Russian phone to a canonical +7XXXXXXXXXX storage form, or null if it isn't a
// valid 10-digit mobile number in disguise. Accepts +7.../8.../7... (11 digits) or a bare
// 10-digit number starting with 9. Mirrors server/src/phone.js — keep both in sync.
export function normalizeRuPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '')
  if (digits.length === 11 && (digits[0] === '7' || digits[0] === '8')) return `+7${digits.slice(1)}`
  if (digits.length === 10 && digits[0] === '9') return `+7${digits}`
  return null
}

// Bare 10-digit subscriber number, no +7/8 trunk prefix — what 1C stores customer phones as
// (see InformationRegister_КонтактнаяИнформация.Представление) and what the user asked to show
// on the QR/label instead of the international +7 storage format.
export function formatPhoneRu(phone: string): string {
  const digits = phone.replace(/\D/g, '').slice(-10)
  return digits.length === 10 ? digits : phone
}

export const stockLabel: Record<string, string> = {
  in_stock: 'В наличии',
  low_stock: 'Осталось мало',
  order: 'Под заказ',
  out_of_stock: 'Нет в наличии',
}
