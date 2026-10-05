import webpush from 'web-push'
import { many, query } from './db.js'

// Lazy, not called at module load — this module gets imported by standalone scripts
// (scripts/send_scheduled_push.mjs) that call dotenv.config() *after* their imports resolve
// (ESM import evaluation order), so process.env.VAPID_* isn't populated yet at import time.
let vapidConfigured = false
function ensureVapidConfigured() {
  if (vapidConfigured) return
  webpush.setVapidDetails(
    `mailto:${process.env.VAPID_CONTACT_EMAIL}`,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  )
  vapidConfigured = true
}

// Subscriptions matching a campaign's audience filter. 'has_card' means linked to a real 1C
// contragent (see project-sportavto35-loyalty-cr memory) — not necessarily a bonus-type card,
// but close enough for a first cut; 'consented' is the marketing-email checkbox in account
// settings, reused here rather than adding a separate push-specific consent flag.
async function subscriptionsForAudience(audience) {
  if (audience === 'has_card') {
    return many(
      `SELECT ps.* FROM push_subscriptions ps
       JOIN users u ON u.id = ps.user_id
       WHERE u.onec_contragent_key IS NOT NULL`,
    )
  }
  if (audience === 'consented') {
    return many(
      `SELECT ps.* FROM push_subscriptions ps
       JOIN users u ON u.id = ps.user_id
       WHERE u.marketing_consent = true`,
    )
  }
  return many('SELECT * FROM push_subscriptions')
}

export async function countSubscribersForAudience(audience) {
  const rows = await subscriptionsForAudience(audience)
  return rows.length
}

// `table` is a fixed internal string (never user input), safe to interpolate for the dead-
// subscription cleanup delete — shared between the customer (push_subscriptions) and staff
// (admin_push_subscriptions) tables since the send/cleanup logic is otherwise identical.
async function sendToSubscriptions(subs, payload, table) {
  let sent = 0
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
      )
      sent++
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await query(`DELETE FROM ${table} WHERE id = $1`, [sub.id])
      } else {
        console.error('push send failed:', sub.id, err.statusCode, err.message)
      }
    }
  }
  return sent
}

// Sends one campaign to every subscription matching its audience. Subscriptions that come back
// 404/410 (Gone) are dead — the browser unsubscribed, uninstalled, etc. — deleted on the spot so
// they don't keep costing a failed send every campaign.
export async function sendCampaign(campaign) {
  ensureVapidConfigured()
  const subs = await subscriptionsForAudience(campaign.audience)
  const payload = JSON.stringify({
    title: campaign.title,
    body: campaign.body,
    image: campaign.image_url || undefined,
    url: campaign.click_url || '/',
  })
  return sendToSubscriptions(subs, payload, 'push_subscriptions')
}

// One-off transactional push to a single customer (not a campaign) — used when staff reply in a
// booking chat, so the client gets notified like a real messenger instead of having to keep
// re-checking the site. Silently a no-op if they never subscribed (no push_subscriptions rows).
export async function sendUserPush(userId, { title, body, url }) {
  ensureVapidConfigured()
  const subs = await many('SELECT * FROM push_subscriptions WHERE user_id = $1', [userId])
  if (subs.length === 0) return 0
  const payload = JSON.stringify({ title, body, url: url || '/' })
  return sendToSubscriptions(subs, payload, 'push_subscriptions')
}

// Mirror of sendUserPush for staff — used when a customer messages in a booking chat. Targets
// whoever is actually responsible for that booking: the top-level admin role (sees everything),
// the sto_admin of that specific shop, and the assigned master if one is set. Deliberately
// excludes call_center (broad read access to every shop, but pushing every shop's chat traffic to
// them would be noisy) — revisit if that turns out to be wrong.
export async function sendAdminPush(shopId, masterId, { title, body, url }) {
  ensureVapidConfigured()
  const subs = await many(
    `SELECT aps.* FROM admin_push_subscriptions aps
     JOIN admin_users au ON au.id = aps.admin_id
     WHERE au.role = 'admin'
        OR (au.role = 'sto_admin' AND au.shop_id = $1)
        OR ($2::text IS NOT NULL AND au.role = 'master' AND au.id = $2)`,
    [shopId, masterId ?? null],
  )
  if (subs.length === 0) return 0
  const payload = JSON.stringify({ title, body, url: url || '/' })
  return sendToSubscriptions(subs, payload, 'admin_push_subscriptions')
}
