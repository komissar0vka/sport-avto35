import { getSiteSettings } from './settings.js'

const YOOKASSA_API = 'https://api.yookassa.ru/v3'

export async function isYookassaEnabled() {
  const s = await getSiteSettings()
  return Boolean(s.yookassa_enabled && s.yookassa_shop_id && s.yookassa_secret_key)
}

function authHeader(shopId, secretKey) {
  return `Basic ${Buffer.from(`${shopId}:${secretKey}`).toString('base64')}`
}

// Idempotence-Key is the order id, so retrying this call for the same order (e.g. the browser
// tab reloading the checkout confirmation step) never creates a second charge on YooKassa's side.
export async function createYookassaPayment({ orderId, amount, description, returnUrl }) {
  const s = await getSiteSettings()
  if (!s.yookassa_enabled || !s.yookassa_shop_id || !s.yookassa_secret_key) {
    const err = new Error('yookassa_not_configured')
    err.code = 'yookassa_not_configured'
    throw err
  }
  const res = await fetch(`${YOOKASSA_API}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: authHeader(s.yookassa_shop_id, s.yookassa_secret_key),
      'Idempotence-Key': orderId,
    },
    body: JSON.stringify({
      amount: { value: amount.toFixed(2), currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: returnUrl },
      description,
      metadata: { orderId },
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    const err = new Error(`yookassa_create_failed: ${res.status} ${body}`)
    err.code = 'yookassa_create_failed'
    throw err
  }
  return res.json()
}

// Used by the webhook handler to re-confirm status directly with YooKassa rather than trusting
// the webhook body alone (YooKassa's v3 notifications aren't signed — this is the documented
// mitigation: look the payment up by id with our own credentials before acting on it).
export async function fetchYookassaPayment(paymentId) {
  const s = await getSiteSettings()
  const res = await fetch(`${YOOKASSA_API}/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authHeader(s.yookassa_shop_id, s.yookassa_secret_key) },
  })
  if (!res.ok) throw new Error(`yookassa_fetch_failed: ${res.status}`)
  return res.json()
}
