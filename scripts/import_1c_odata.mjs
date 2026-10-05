// Real product import from the live 1C:УТ11 OData interface — replaces the stale/wrong
// CommerceML file-based import (scripts/import_1c.py + import_to_db.mjs), which turned out to
// be pulling from the wrong category branch (household goods, not auto parts).
//
// The 1C server (192.168.1.16) only lives on the office LAN. This script expects an SSH local
// port-forward to reach it — already running as a persistent unit, `systemctl status
// onec-tunnel.service` (a plain `ssh -N -L 8016:192.168.1.16:80 ...`, creds:
// server/secrets/glpi_office_vm.txt). Point ONEC_ODATA_URL elsewhere if run from somewhere with
// direct LAN access instead.
//
// READ-ONLY against 1C — this script only ever does GET. Never add writes here.
//
// Runs automatically every 15 minutes via cron (`crontab -l`):
//   */15 * * * * cd /root/sport-avto35 && /usr/bin/node scripts/import_1c_odata.mjs >> /var/log/sport-avto35/onec_import.log 2>&1
// and can also be triggered on demand from the admin panel (POST /api/admin/onec-sync/run, see
// server/src/admin.js), which calls runImport() below directly in-process rather than spawning a
// second copy of this script.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const ODATA_BASE = process.env.ONEC_ODATA_URL || 'http://127.0.0.1:8016/trade_cop/odata/standard.odata'
const REQUEST_TIMEOUT_MS = 30000

// Postgres session-level advisory lock — held on one dedicated client for the run's whole
// duration, released (or auto-released on disconnect) at the end. Prevents two overlapping
// imports (a slow manual trigger overlapping the next cron tick, or two cron ticks if one run
// ever took >15 min) from writing over each other. Arbitrary but stable key — has no meaning
// beyond "the 1C import lock", never reused for anything else.
const IMPORT_LOCK_KEY = 727181503

// Normalized SKU -> "/img/products/<path>", built once from a CommerceML export that actually
// has real photos (the OData interface has none — Catalog_ОСМИ_Картинки is empty on this 1C
// instance). Every resolvable product is listed regardless of whether it has a match here
// (2026-08-17: reversed the earlier photo-required filter now that the site has a real
// "Фото товара отсутствует" placeholder, src/components/ui/Placeholder.tsx's fallbackImage) —
// this is just an image source now, not an inclusion filter.
const PRODUCT_PHOTOS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'server', 'data', 'product_photos.json'), 'utf-8'))
const normSku = (s) => s.trim().toUpperCase().replace(/\s+/g, '')

// Real retail price types (Catalog_ТипыЦенНоменклатуры — NOT the empty Catalog_ТипыЦен).
// A single type doesn't cover most items (confirmed empirically: most flagged items have no
// price under "Автомаркет" specifically, only under one of the per-shop types) — so price
// resolution tries these in order and takes the first one an item actually has.
const RETAIL_PRICE_TYPES = [
  { name: 'Автомаркет', key: '80a12982-0512-11df-b97e-003048bada8f' },
  { name: 'Гончарная', key: '3e10a2e2-75c2-11e7-bc1e-0cc47ac3b0f3' },
  { name: 'Ильюшина', key: '2aed3771-c4c3-11e5-ba2b-00151753b84c' },
  { name: 'СОХ Розница', key: '2fa49197-61b0-11ed-97b1-9457a55cb206' },
]

function readOnecCreds() {
  const text = fs.readFileSync(path.join(__dirname, '..', 'server', 'secrets', 'onec_odata.txt'), 'utf-8')
  const user = text.match(/username:\s*(.+)/)?.[1]?.trim()
  const pass = text.match(/password:\s*(.+)/)?.[1]?.trim()
  if (!user || !pass) throw new Error('could not parse onec_odata.txt')
  return { user, pass }
}
const { user: ONEC_USER, pass: ONEC_PASS } = readOnecCreds()
const AUTH_HEADER = 'Basic ' + Buffer.from(`${ONEC_USER}:${ONEC_PASS}`).toString('base64')

async function odataFetch(pathAndQuery) {
  const url = `${ODATA_BASE}/${pathAndQuery}`
  const res = await fetch(url, { headers: { Authorization: AUTH_HEADER }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`OData ${res.status} for ${pathAndQuery}`)
  const json = await res.json()
  if (json['odata.error']) throw new Error(`OData error for ${pathAndQuery}: ${JSON.stringify(json['odata.error'])}`)
  return json
}

// Paginate an OData collection. $orderby is mandatory here, not cosmetic: without an explicit
// stable sort, consecutive $top/$skip pages against a live, concurrently-written 1C server are
// NOT guaranteed to be disjoint — confirmed empirically (2841 rows fetched for a set that
// $count reports as 2841 turned out to have only 1600 distinct keys once $orderby was added).
async function fetchAllPaged(entitySetPath, query, orderByField, pageSize = 1000) {
  const all = []
  let skip = 0
  for (;;) {
    const sep = query ? '&' : ''
    const json = await odataFetch(
      `${entitySetPath}?${query}${sep}$format=json&$orderby=${encodeURIComponent(orderByField)}&$top=${pageSize}&$skip=${skip}`,
    )
    const page = json.value ?? []
    all.push(...page)
    if (page.length < pageSize) break
    skip += pageSize
  }
  return all
}

const CYR_TO_LAT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
}
function slugify(title) {
  return title
    .toLowerCase()
    .split('')
    .map((ch) => CYR_TO_LAT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'category'
}

function humanize(title) {
  return title.trim().replace(/\s{2,}/g, ' ')
}

function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
}

// "При ошибке 1С не затирать последние корректные цены/остатки" — a 1C-side glitch that returns
// 200 with an empty/truncated nomenclature list wouldn't throw in the normal fetch/parse path, so
// this is a second line of defense specifically against a *silent* partial response: refuse to
// apply a run whose product count looks broken relative to the last known-good one. Pulled out as
// its own pure function so the threshold logic has a direct unit test (scripts/import_1c_odata.test.mjs)
// without needing a live 1C/DB connection.
const MIN_ABSOLUTE_PRODUCTS = 50
export function shouldAbortImport(newCount, lastGoodCount) {
  if (newCount < MIN_ABSOLUTE_PRODUCTS) return true
  if (lastGoodCount > 0 && newCount < lastGoodCount * 0.5) return true
  return false
}

// Resolves Catalog_Склады names for exactly the warehouse keys this run's balance/reserve rows
// actually used — never the full ~670-row catalog (see server/src/warehouses.js for why that
// catalog is too messy to use wholesale: delivery vehicles, supplier float, back-office rooms
// alongside real shop floors). Same batched-by-key-used pattern as producer-name resolution below.
async function resolveWarehouseNames(keysUsed) {
  const name = new Map()
  const keys = [...keysUsed].filter((k) => k && k !== '00000000-0000-0000-0000-000000000000')
  const BATCH = 15
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH)
    const filter = batch.map((k) => `Ref_Key%20eq%20guid'${k}'`).join('%20or%20')
    try {
      const rows = await fetchAllPaged(`Catalog_${encodeURIComponent('Склады')}`, `$filter=${filter}&$select=Ref_Key,Description`, 'Ref_Key', 1000)
      for (const r of rows) name.set(r.Ref_Key, r.Description)
    } catch (err) {
      console.warn(`  warehouse name batch at offset ${i} failed (${err.message}) — those ${batch.length} will show as "Склад <key>"`)
    }
  }
  return name
}

async function logStart(pool, trigger) {
  const id = newId()
  await pool.query(`INSERT INTO onec_sync_log (id, trigger, status) VALUES ($1, $2, 'running')`, [id, trigger])
  return id
}

async function logFinish(pool, id, patch) {
  await pool.query(
    `UPDATE onec_sync_log SET finished_at = now(), status = $2, products_processed = $3,
       prices_updated = $4, stock_updated = $5, errors_count = $6, error_message = $7 WHERE id = $1`,
    [id, patch.status, patch.productsProcessed ?? null, patch.pricesUpdated ?? null, patch.stockUpdated ?? null, patch.errorsCount ?? 0, patch.errorMessage ?? null],
  ).catch((err) => console.error('failed to write sync log:', err.message)) // logging must never mask the real result
}

export async function runImport({ trigger = 'cron' } = {}) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const lockClient = await pool.connect()
  let logId

  try {
    const { rows: lockRows } = await lockClient.query('SELECT pg_try_advisory_lock($1) AS got', [IMPORT_LOCK_KEY])
    if (!lockRows[0].got) {
      console.log('Another import is already running — skipping this run.')
      return { status: 'skipped_locked' }
    }

    logId = await logStart(pool, trigger)
    let errorsCount = 0

    console.log('Fetching nomenclature groups (categories)...')
    const groups = await fetchAllPaged(`Catalog_${encodeURIComponent('НоменклатурныеГруппы')}`, '$select=Ref_Key,Description', 'Ref_Key')
    const groupName = new Map(groups.map((g) => [g.Ref_Key, g.Description]))
    console.log(`  ${groupName.size} groups`)

    console.log('Fetching nomenclature flagged for site export (СА_ВыгруженНаСайт=true)...')
    const flag = encodeURIComponent('СА_ВыгруженНаСайт')
    const nomenclature = await fetchAllPaged(
      `Catalog_${encodeURIComponent('Номенклатура')}`,
      `$filter=${flag}%20eq%20true%20and%20IsFolder%20eq%20false&$select=Ref_Key,Code,Description,${encodeURIComponent('Артикул')},${encodeURIComponent('Производитель_Key')},${encodeURIComponent('НоменклатурнаяГруппа_Key')},${encodeURIComponent('ДополнительноеОписаниеНоменклатуры')}`,
      'Ref_Key',
    )
    console.log(`  ${nomenclature.length} products`)

    // Производитель_Key on Catalog_Номенклатура points at Catalog_Контрагенты (confirmed via the
    // metadata Association), NOT the separate/unrelated Catalog_Производители — that catalog
    // exists but isn't what's actually referenced, discovered by a failed guid lookup during
    // testing (every resolved brand came back empty). Контрагенты has 114K+ rows, so resolve only
    // the specific keys our flagged products actually use, batched via OR-chained filters.
    console.log('Resolving manufacturer names (Catalog_Контрагенты, batched by key actually used)...')
    const producerKeysUsed = [...new Set(nomenclature.map((n) => n['Производитель_Key']).filter((k) => k && k !== '00000000-0000-0000-0000-000000000000'))]
    const producerName = new Map()
    const BATCH = 15
    for (let i = 0; i < producerKeysUsed.length; i += BATCH) {
      const batch = producerKeysUsed.slice(i, i + BATCH)
      const filter = batch.map((k) => `Ref_Key%20eq%20guid'${k}'`).join('%20or%20')
      try {
        const rows = await fetchAllPaged(`Catalog_${encodeURIComponent('Контрагенты')}`, `$filter=${filter}&$select=Ref_Key,Description`, 'Ref_Key', 1000)
        for (const r of rows) producerName.set(r.Ref_Key, r.Description)
      } catch (err) {
        console.warn(`  batch at offset ${i} failed (${err.message}) — those ${batch.length} brands will be left blank`)
        errorsCount++
      }
    }
    console.log(`  resolved ${producerName.size}/${producerKeysUsed.length} manufacturer names`)

    console.log('Fetching current retail prices (SliceLast, all shop price types, lowest priority first so higher-priority overwrites)...')
    const priceByItem = new Map()
    // Reversed so RETAIL_PRICE_TYPES[0] (highest priority) ends up written last and wins.
    for (const { name, key } of [...RETAIL_PRICE_TYPES].reverse()) {
      const priceTypeFilter = encodeURIComponent('ТипЦен_Key') + `%20eq%20guid'${key}'`
      const rows = await fetchAllPaged(
        `InformationRegister_${encodeURIComponent('ЦеныНоменклатуры')}_RecordType/SliceLast(Period=datetime'2029-01-01T00:00:00',Condition='')`,
        `$filter=${priceTypeFilter}&$select=${encodeURIComponent('Номенклатура_Key')},${encodeURIComponent('Цена')}`,
        'Номенклатура_Key',
      )
      for (const r of rows) {
        const price = Number(r['Цена'])
        if (price > 0) priceByItem.set(r['Номенклатура_Key'], price)
      }
      console.log(`  ${name}: ${rows.length} rows`)
    }
    console.log(`  ${priceByItem.size} items have a resolved price across all types`)

    // ---- stock: balance and reserve, both keyed by (item, warehouse) ----
    console.log('Fetching stock balances by warehouse (Склад_Key kept, not collapsed)...')
    const balanceRows = await fetchAllPaged(
      `AccumulationRegister_${encodeURIComponent('ТоварыНаСкладах')}/Balance()`,
      `$select=${encodeURIComponent('Склад_Key')},${encodeURIComponent('Номенклатура_Key')},${encodeURIComponent('КоличествоBalance')}`,
      'Номенклатура_Key',
    )
    console.log(`  ${balanceRows.length} balance rows`)

    console.log('Fetching reserved quantities by warehouse...')
    const reserveRows = await fetchAllPaged(
      `AccumulationRegister_${encodeURIComponent('ТоварыВРезервеНаСкладах')}/Balance()`,
      `$select=${encodeURIComponent('Склад_Key')},${encodeURIComponent('Номенклатура_Key')},${encodeURIComponent('КоличествоBalance')}`,
      'Номенклатура_Key',
    )
    console.log(`  ${reserveRows.length} reserve rows`)

    // itemKey -> warehouseKey -> { balance, reserved }
    const byItemWarehouse = new Map()
    function bump(rows, field) {
      for (const r of rows) {
        const itemKey = r['Номенклатура_Key']
        const whKey = r['Склад_Key']
        const qty = Number(r['КоличествоBalance'])
        if (!byItemWarehouse.has(itemKey)) byItemWarehouse.set(itemKey, new Map())
        const perWh = byItemWarehouse.get(itemKey)
        const cur = perWh.get(whKey) ?? { balance: 0, reserved: 0 }
        cur[field] += qty
        perWh.set(whKey, cur)
      }
    }
    bump(balanceRows, 'balance')
    bump(reserveRows, 'reserved')

    const warehouseKeysUsed = new Set()
    for (const perWh of byItemWarehouse.values()) for (const whKey of perWh.keys()) warehouseKeysUsed.add(whKey)
    console.log(`Resolving ${warehouseKeysUsed.size} distinct warehouse names...`)
    const warehouseName = await resolveWarehouseNames(warehouseKeysUsed)

    // Available (reserve-adjusted, never negative) stock per item, summed across warehouses —
    // this is what products.stock's in_stock/low_stock/order bucket is now based on, replacing
    // the earlier raw-balance sum (a reserved unit isn't actually available to sell again).
    const availableByItem = new Map()
    for (const [itemKey, perWh] of byItemWarehouse) {
      let total = 0
      for (const { balance, reserved } of perWh.values()) total += Math.max(0, balance - reserved)
      availableByItem.set(itemKey, total)
    }

    // ---- build category rows (only groups actually used by exported items) ----
    const usedGroupKeys = new Set(nomenclature.map((n) => n['НоменклатурнаяГруппа_Key']).filter(Boolean))
    const categories = [...usedGroupKeys]
      .filter((key) => groupName.has(key) && groupName.get(key) !== 'Не использовать')
      .map((key) => {
        const title = groupName.get(key)
        return { id: key, slug: slugify(title), title, productCount: 0 }
      })
    // productCount is filled in below from the actual resolved `products` list, not from the raw
    // flagged nomenclature — plenty of flagged items don't end up sellable (no price/stock), and
    // showing the raw flagged count on category tiles would visibly overstate how much is there.

    // ---- build product rows ----
    const products = []
    const stockByProductWarehouse = [] // flat rows for product_stock_by_warehouse
    for (const n of nomenclature) {
      const groupKey = n['НоменклатурнаяГруппа_Key']
      const category = categories.find((c) => c.id === groupKey)
      if (!category) continue // skip items in "Не использовать" or unresolved groups

      const qty = availableByItem.get(n.Ref_Key) ?? 0
      let stock, deliveryDays
      if (qty <= 0) { stock = 'order'; deliveryDays = 5 }
      else if (qty <= 3) { stock = 'low_stock'; deliveryDays = 1 }
      else { stock = 'in_stock'; deliveryDays = 0 }

      const price = priceByItem.get(n.Ref_Key)
      if (!price || price <= 0) continue // no current retail price — don't show unsellable items

      let sku = (n['Артикул'] || '').trim()
      if (sku.length < 2) sku = n.Code?.trim() || n.Ref_Key.slice(0, 8)

      const photo = PRODUCT_PHOTOS[normSku(sku)]

      products.push({
        id: n.Ref_Key,
        sku,
        title: humanize(n.Description),
        brand: producerName.get(n['Производитель_Key']) || '',
        categorySlug: category.slug,
        images: photo ? [photo] : [],
        price: Math.round(price),
        currency: 'RUB',
        stock,
        deliveryDays,
        description: (n['ДополнительноеОписаниеНоменклатуры'] || '').slice(0, 1000),
      })

      const perWh = byItemWarehouse.get(n.Ref_Key)
      if (perWh) {
        for (const [whKey, { balance, reserved }] of perWh) {
          const available = Math.max(0, balance - reserved)
          if (available <= 0 && reserved <= 0) continue // nothing to record for this warehouse
          stockByProductWarehouse.push({
            productId: n.Ref_Key,
            warehouseKey: whKey === '00000000-0000-0000-0000-000000000000' ? 'unspecified' : whKey,
            warehouseName: whKey === '00000000-0000-0000-0000-000000000000' ? 'Без указания склада' : (warehouseName.get(whKey) ?? `Склад ${whKey.slice(0, 8)}`),
            reserved,
            stock: available,
          })
        }
      }
    }
    console.log(`Resolved ${products.length} sellable products (had a category + a positive price) out of ${nomenclature.length} flagged`)

    // ---- safety guard: don't let a suspicious/partial run wipe out good data ----
    // "не затирать последние корректные цены/остатки при ошибке 1С" — a 1C-side glitch that
    // returns 200 with an empty/truncated nomenclature list wouldn't throw above, so this is a
    // second line of defense specifically against a *silent* partial response: compare against
    // the last successful run's count and refuse to touch the catalog if this run looks broken.
    const { rows: lastGoodRows } = await pool.query(
      `SELECT products_processed FROM onec_sync_log WHERE status = 'success' AND products_processed IS NOT NULL ORDER BY started_at DESC LIMIT 1`,
    )
    const lastGoodCount = lastGoodRows[0]?.products_processed ?? 0
    if (shouldAbortImport(products.length, lastGoodCount)) {
      const msg = `Refusing to apply: got ${products.length} sellable products, last good run had ${lastGoodCount} — looks like a partial/broken 1C response, not a real catalog change.`
      console.error(msg)
      await logFinish(pool, logId, { status: 'error', productsProcessed: products.length, errorsCount: errorsCount + 1, errorMessage: msg })
      return { status: 'error', errorMessage: msg }
    }

    const sellableCountByCategory = new Map()
    for (const p of products) sellableCountByCategory.set(p.categorySlug, (sellableCountByCategory.get(p.categorySlug) ?? 0) + 1)
    for (const c of categories) c.productCount = sellableCountByCategory.get(c.slug) ?? 0

    // ---- upsert into Postgres ----
    console.log('Upserting categories...')
    for (const c of categories) {
      await pool.query(
        `INSERT INTO categories (id, slug, title, product_count, source) VALUES ($1,$2,$3,$4,'1c')
         ON CONFLICT (id) DO UPDATE SET slug=$2, title=$3, product_count=$4, source='1c'`,
        [c.id, c.slug, c.title, c.productCount],
      )
    }

    console.log('Upserting products...')
    let pricesUpdated = 0
    let stockUpdated = 0
    for (const p of products) {
      try {
        await pool.query(
          `INSERT INTO products (id, sku, title, brand, category_slug, images, price, currency, stock, delivery_days,
             rating, reviews_count, is_original, compatible_vehicle_ids, description, specs, analog_skus, source, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,0,false,'[]',$11,'{}','[]','1c',now())
           ON CONFLICT (id) DO UPDATE SET sku=$2, title=$3, brand=$4, category_slug=$5, images=$6, price=$7,
             currency=$8, stock=$9, delivery_days=$10, description=$11, source='1c', updated_at=now()`,
          [p.id, p.sku, p.title, p.brand, p.categorySlug, JSON.stringify(p.images), p.price, p.currency, p.stock, p.deliveryDays, p.description],
        )
        pricesUpdated++
        stockUpdated++
      } catch (err) {
        console.warn(`  failed to upsert product ${p.id} (${p.sku}): ${err.message}`)
        errorsCount++
      }
    }

    console.log('Rewriting per-warehouse stock...')
    const productIds = products.map((p) => p.id)
    await pool.query(`DELETE FROM product_stock_by_warehouse WHERE product_id = ANY($1)`, [productIds])
    for (const row of stockByProductWarehouse) {
      try {
        await pool.query(
          `INSERT INTO product_stock_by_warehouse (product_id, warehouse_key, warehouse_name, reserved, stock, updated_at)
           VALUES ($1,$2,$3,$4,$5,now())
           ON CONFLICT (product_id, warehouse_key) DO UPDATE SET warehouse_name=$3, reserved=$4, stock=$5, updated_at=now()`,
          [row.productId, row.warehouseKey, row.warehouseName, row.reserved, row.stock],
        )
      } catch (err) {
        console.warn(`  failed to upsert stock row for ${row.productId}/${row.warehouseKey}: ${err.message}`)
        errorsCount++
      }
    }
    console.log(`  ${stockByProductWarehouse.length} per-warehouse rows`)

    console.log('Removing old 1C-sourced rows not in this import (stale catalog cleanup)...')
    const removedProducts = await pool.query(`DELETE FROM products WHERE source = '1c' AND NOT (id = ANY($1)) RETURNING id`, [productIds])
    const categoryIds = categories.map((c) => c.id)
    const removedCategories = await pool.query(`DELETE FROM categories WHERE source = '1c' AND NOT (id = ANY($1)) RETURNING id`, [categoryIds])
    console.log(`Removed ${removedProducts.rowCount} old products, ${removedCategories.rowCount} old categories`)

    console.log('Done.')
    await logFinish(pool, logId, { status: 'success', productsProcessed: products.length, pricesUpdated, stockUpdated, errorsCount })
    return { status: 'success', productsProcessed: products.length, pricesUpdated, stockUpdated, errorsCount }
  } catch (err) {
    console.error(err)
    if (logId) await logFinish(pool, logId, { status: 'error', errorMessage: err.message, errorsCount: 1 })
    return { status: 'error', errorMessage: err.message }
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [IMPORT_LOCK_KEY]).catch(() => {})
    lockClient.release()
    await pool.end()
  }
}

// CLI entrypoint — `node scripts/import_1c_odata.mjs` (cron) runs this; importing runImport from
// elsewhere (the admin manual-trigger endpoint) does not.
if (import.meta.url === `file://${process.argv[1]}`) {
  runImport({ trigger: 'cron' }).then((result) => {
    if (result.status === 'error') process.exit(1)
  })
}
