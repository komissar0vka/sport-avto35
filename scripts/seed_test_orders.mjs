// One-off: seed 3 realistic test orders so the user can test GET /api/1c/orders from 1C
// against real data before wiring up anything on the 1C side. Mirrors the real insert shape
// used by POST /account/orders in server/src/account.js (same columns, same id/number scheme).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  const users = {
    owner: (await pool.query('SELECT id FROM users WHERE email=$1', [process.env.SEED_OWNER_EMAIL || 'owner@example.com'])).rows[0]?.id,
    customer1: (await pool.query('SELECT id FROM users WHERE email=$1', [process.env.SEED_CUSTOMER1_EMAIL || 'customer1@example.com'])).rows[0]?.id,
    customer2: (await pool.query('SELECT id FROM users WHERE email=$1', [process.env.SEED_CUSTOMER2_EMAIL || 'customer2@example.com'])).rows[0]?.id,
  }
  for (const [k, v] of Object.entries(users)) {
    if (!v) throw new Error(`user not found: ${k}`)
  }

  const shop1 = (await pool.query(`SELECT id, name, address FROM shops WHERE id='sh1'`)).rows[0]
  const shop2 = (await pool.query(`SELECT id, name, address FROM shops WHERE id='sh2'`)).rows[0]

  const products = (
    await pool.query(`SELECT id, sku, title, price, images FROM products WHERE price > 0 ORDER BY random() LIMIT 6`)
  ).rows

  const plans = [
    {
      userId: users.owner,
      status: 'new',
      deliveryMethod: 'pickup',
      shopId: shop1.id,
      address: null,
      bonusesUsed: 200,
      promoCode: null,
      paymentStatus: 'unpaid',
      items: [products[0], products[1]],
    },
    {
      userId: users.customer1,
      status: 'processing',
      deliveryMethod: 'courier',
      shopId: null,
      address: 'г. Вологда, ул. Мира, д. 15, кв. 42',
      bonusesUsed: 0,
      promoCode: 'LETO2026',
      paymentStatus: 'unpaid',
      items: [products[2]],
    },
    {
      userId: users.customer2,
      status: 'completed',
      deliveryMethod: 'pickup',
      shopId: shop2.id,
      address: null,
      bonusesUsed: 0,
      promoCode: null,
      paymentStatus: 'paid', // simulates a manually-marked-paid cash order, to exercise the paid branch too
      items: [products[3], products[4], products[5]],
    },
  ]

  for (const plan of plans) {
    const total = plan.items.reduce((sum, p) => sum + p.price, 0) - plan.bonusesUsed
    const id = randomUUID()
    const countRow = (await pool.query(`SELECT count(*)::int AS c FROM orders`)).rows[0]
    const number = String(10000 + countRow.c + 1)

    await pool.query(
      `INSERT INTO orders (id, number, user_id, status, total, delivery_method, shop_id, address, bonuses_used, promo_code, payment_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, number, plan.userId, plan.status, Math.max(0, total), plan.deliveryMethod, plan.shopId, plan.address, plan.bonusesUsed, plan.promoCode, plan.paymentStatus],
    )
    for (const p of plan.items) {
      await pool.query(
        `INSERT INTO order_items (order_id, product_id, title, sku, image, quantity, price)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, p.id, p.title, p.sku, p.images?.[0] ?? null, 1, p.price],
      )
    }
    console.log(`created order №${number} (${id}) — ${plan.status}/${plan.paymentStatus}, ${plan.items.length} items, total ${Math.max(0, total)}`)
  }

  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
