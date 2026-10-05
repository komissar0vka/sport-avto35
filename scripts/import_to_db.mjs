// Upserts the categories/products JSON produced by import_1c.py into
// PostgreSQL. Products/categories are tagged source='1c'; rows added
// manually through the admin panel (source='manual') are never touched.
// Run after `npm run import:1c` (which regenerates the JSON files).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const DATA_DIR = path.join(__dirname, '..', 'public', 'data')

async function main() {
  const categories = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'categories.json'), 'utf-8'))
  const products = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'products.json'), 'utf-8'))

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  console.log(`Upserting ${categories.length} categories, ${products.length} products...`)

  for (const c of categories) {
    await pool.query(
      `INSERT INTO categories (id, slug, title, image, icon, product_count, source)
       VALUES ($1,$2,$3,$4,$5,$6,'1c')
       ON CONFLICT (id) DO UPDATE SET slug=$2, title=$3, image=$4, icon=$5, product_count=$6, source='1c'`,
      [c.id, c.slug, c.title, c.image, c.icon ?? null, c.productCount],
    )
  }

  // rating/reviews_count are intentionally excluded from the ON CONFLICT UPDATE: 1C never supplies
  // real values for them (import_1c.py hardcodes 0), but real customer reviews (see reviews table)
  // update these same columns on the existing row — a re-import must not wipe that out.
  for (const p of products) {
    await pool.query(
      `INSERT INTO products (id, sku, title, brand, category_slug, images, price, old_price, currency, stock,
         delivery_days, rating, reviews_count, is_original, compatible_vehicle_ids, description, specs,
         analog_skus, original_sku, source, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'1c',now())
       ON CONFLICT (id) DO UPDATE SET sku=$2, title=$3, brand=$4, category_slug=$5, images=$6, price=$7,
         old_price=$8, currency=$9, stock=$10, delivery_days=$11,
         is_original=$14, compatible_vehicle_ids=$15, description=$16, specs=$17, analog_skus=$18,
         original_sku=$19, source='1c', updated_at=now()`,
      [
        p.id, p.sku, p.title, p.brand ?? '', p.categorySlug, JSON.stringify(p.images ?? []), p.price,
        p.oldPrice ?? null, p.currency ?? 'RUB', p.stock, p.deliveryDays ?? 0, p.rating ?? 0, p.reviewsCount ?? 0,
        p.isOriginal ?? false, JSON.stringify(p.compatibleVehicleIds ?? []), p.description ?? '',
        JSON.stringify(p.specs ?? {}), JSON.stringify(p.analogSkus ?? []), p.originalSku ?? null,
      ],
    )
  }

  const currentIds = products.map((p) => p.id)
  const removed = await pool.query(
    `DELETE FROM products WHERE source = '1c' AND NOT (id = ANY($1)) RETURNING id`,
    [currentIds],
  )
  const currentCatIds = categories.map((c) => c.id)
  const removedCats = await pool.query(
    `DELETE FROM categories WHERE source = '1c' AND NOT (id = ANY($1)) RETURNING id`,
    [currentCatIds],
  )

  console.log(`Done. Removed ${removed.rowCount} stale 1C products, ${removedCats.rowCount} stale categories.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
