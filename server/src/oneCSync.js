import { query } from './db.js'
import { newId } from './crypto.js'

// Placeholder for the outbound 1C stock-sync integration. There is currently no live connection
// to 1C — only the one-way CommerceML XML import (scripts/import_1c.py) that reads *from* an
// export the user drops on disk. When staff accept an order, the real integration should tell 1C
// to decrement each ordered SKU's remaining quantity so the two systems don't drift apart.
// Until there's a real exchange endpoint/credentials, this just queues the intended deltas in
// onec_export_queue — a future worker can drain `status = 'pending'` rows and push them to 1C,
// marking each `sent`/`failed`, without the order-acceptance code needing to change at all.
export async function queueStockDecrement(orderId, items) {
  for (const item of items) {
    if (!item.sku) continue
    await query(
      `INSERT INTO onec_export_queue (id, order_id, sku, product_id, delta, status) VALUES ($1,$2,$3,$4,$5,'pending')`,
      [newId(), orderId, item.sku, item.product_id ?? null, -Math.abs(item.quantity)],
    )
  }
}
