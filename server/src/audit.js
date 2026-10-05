import { query } from './db.js'
import { newId } from './crypto.js'

// One line in the admin action log (see admin_audit in schema.sql) — shown on the sto.
// /testnewdesign «История» screen next to booking_events and schedule_history.
export async function logAudit(admin, { shopId = null, entity, entityId = null, message }) {
  try {
    await query(
      'INSERT INTO admin_audit (id, actor_id, actor_name, shop_id, entity, entity_id, message) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [newId(), admin?.id ?? null, admin ? admin.full_name || admin.username : null, shopId, entity, entityId, message],
    )
  } catch (err) {
    // The log must never break the action it describes.
    console.error('audit log failed:', err.message)
  }
}
