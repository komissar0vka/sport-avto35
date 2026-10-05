// One-off (and re-runnable) pass: attach real photos to live products from
// server/data/product_photos.json (normalized SKU -> "/img/products/<path>", built from a
// CommerceML export with real photos — see project memory / import_1c_odata.mjs header).
// User's explicit call: products without a real photo shouldn't stay listed, so this also
// deletes any source='1c' product with no photo match. Prices/stock are untouched here —
// those keep coming from the live OData import (import_1c_odata.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const norm = (s) => s.trim().toUpperCase().replace(/\s+/g, '')

async function main() {
  const mapping = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'server', 'data', 'product_photos.json'), 'utf-8'))

  const { rows: products } = await pool.query("SELECT id, sku FROM products WHERE source = '1c'")

  let updated = 0
  let deleted = 0
  for (const p of products) {
    const imagePath = mapping[norm(p.sku)]
    if (imagePath) {
      await pool.query('UPDATE products SET images = $1 WHERE id = $2', [JSON.stringify([imagePath]), p.id])
      updated++
    } else {
      await pool.query('DELETE FROM products WHERE id = $1', [p.id])
      deleted++
    }
  }

  console.log(`Photos attached: ${updated}`)
  console.log(`Removed (no photo match): ${deleted}`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
