import { Router } from 'express'
import { one, query } from './db.js'
import { fetchYookassaPayment } from './payments.js'
import { getSiteSettings } from './settings.js'

export const paymentsWebhookRouter = Router()

// YooKassa's v3 webhook notifications aren't cryptographically signed, so we never trust the
// posted body for the actual status — we only use it to learn *which* payment to look up, then
// re-fetch that payment from YooKassa with our own secret key before writing anything to the DB.
paymentsWebhookRouter.post('/yookassa/webhook', async (req, res) => {
  try {
    const settings = await getSiteSettings()
    if (!settings.yookassa_enabled) return res.status(200).json({ ok: true })

    const paymentId = req.body?.object?.id
    if (!paymentId) return res.status(200).json({ ok: true })

    const payment = await fetchYookassaPayment(paymentId)
    const orderId = payment.metadata?.orderId
    if (!orderId) return res.status(200).json({ ok: true })

    const order = await one('SELECT * FROM orders WHERE id = $1', [orderId])
    if (!order) return res.status(200).json({ ok: true })

    if (payment.status === 'succeeded') {
      await query(
        `UPDATE orders SET payment_status = 'paid', payment_id = $1, paid_at = now(),
                status = CASE WHEN status = 'new' THEN 'processing' ELSE status END
         WHERE id = $2`,
        [paymentId, orderId],
      )
    } else if (payment.status === 'canceled') {
      await query(`UPDATE orders SET payment_status = 'failed', payment_id = $1 WHERE id = $2`, [paymentId, orderId])
    } else if (payment.status === 'waiting_for_capture' || payment.status === 'pending') {
      await query(`UPDATE orders SET payment_status = 'pending', payment_id = $1 WHERE id = $2`, [paymentId, orderId])
    }

    res.status(200).json({ ok: true })
  } catch (err) {
    // Still 200 — a 4xx/5xx makes YooKassa retry the same notification, which is fine, but if the
    // failure is on our side (e.g. a transient DB hiccup) we've already logged it and don't want
    // an infinite retry storm; genuine transient errors will self-heal on the next status change.
    console.error('yookassa webhook error:', err.message)
    res.status(200).json({ ok: true })
  }
})
