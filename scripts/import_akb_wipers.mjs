// Imports car batteries (АКБ) and wiper blades from the 1C CommerceML export
// at /root/1cNomenclature into the `products` table, tagged source='manual' so
// neither the OData sync (import_1c_odata.mjs) nor the CommerceML sync
// (import_to_db.mjs) — both delete-stale scoped to source='1c' — ever touch them.
//
// Structured attributes (capacity/CCA/polarity/size for batteries; type/length/
// position for wipers) are parsed out of the 1C product name into products.specs,
// which the catalog faceted filter and the product page both read directly.
//
// Re-runnable: upserts by 1C GUID, and delete-stale is scoped to
// source='manual' AND category_slug IN (the two categories this script owns),
// so dropping a fresh export and re-running keeps the catalog in sync.
//
// Usage:  node scripts/import_akb_wipers.mjs            (real import)
//         node scripts/import_akb_wipers.mjs --dry-run  (parse + print, no writes)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const SRC_DIR = '/root/1cNomenclature'
const IMPORT_XML = path.join(SRC_DIR, 'Copy of Copy of import.xml')
const OFFERS_XML = path.join(SRC_DIR, 'Copy of Copy of offers.xml')
const IMG_SRC_DIR = path.join(SRC_DIR, 'import_files')
const IMG_OUT_DIR = path.join(__dirname, '..', 'public', 'img', 'products')
const RETAIL_PRICE_TYPE = 'a7dcfecd-d59d-11dd-be7d-00151753b84d'
// "Производитель" property — its <Значение> on a product is a value-id that has to
// be resolved through this property's own <ВариантыЗначений> dictionary.
const BRAND_PROP = 'b551050f-ecff-11e4-970b-00151753b84c'

const DRY = process.argv.includes('--dry-run')

const CATEGORIES = [
  { id: 'sa-cat-akkumulyatory', slug: 'akkumulyatory', title: 'Аккумуляторы', icon: 'bag' },
  { id: 'sa-cat-stekloochistiteli', slug: 'stekloochistiteli', title: 'Щётки стеклоочистителя', icon: 'bag' },
]

function unescape(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

// ---- attribute parsers ------------------------------------------------------

const NBSP = / /g

function normNum(s) {
  return s.replace(',', '.').replace(/\s+/g, '')
}

function parseBattery(name) {
  const n = name.replace(NBSP, ' ')
  const specs = {}

  // capacity: "60Ач" / "60 Aч" — the letter is Latin A or Cyrillic А depending on the row
  const cap = n.match(/(\d+(?:[.,]\d+)?)\s*[AА][чhЧ]/i)
  if (cap) specs['Ёмкость, А·ч'] = normNum(cap[1])

  // starting current: 3-4 digits followed by a bare "А"/"A" that is NOT part of "Ач"/"Ah"
  const cca = n.match(/(\d{3,4})\s*[АA](?![чhЧ])/)
  if (cca) specs['Пусковой ток, А'] = cca[1]

  // the bracket notation "(- +)" / "(+ -)" is the authoritative terminal layout;
  // fall back to the о.п./п.п. abbreviation when it's absent
  if (/\(\s*-\s*\+\s*\)/.test(n)) specs['Полярность'] = 'обратная'
  else if (/\(\s*\+\s*-\s*\)/.test(n)) specs['Полярность'] = 'прямая'
  else if (/\bо\s*\.?\s*п\s*\.?/i.test(n)) specs['Полярность'] = 'обратная'
  else if (/\bп\s*\.?\s*п\s*\.?/i.test(n)) specs['Полярность'] = 'прямая'

  const dims = n.match(/(\d{2,3})\s*[*x×хX]\s*(\d{2,3})\s*[*x×хX]\s*(\d{2,3})/)
  if (dims) specs['Габариты, мм'] = `${dims[1]}×${dims[2]}×${dims[3]}`

  let tech = null
  if (/\bAGM\b/i.test(n)) tech = 'AGM'
  else if (/\bEFB\b/i.test(n)) tech = 'EFB'
  else if (/\bGEL\b/i.test(n)) tech = 'GEL'
  else if (/\bVRLA\b/i.test(n)) tech = 'VRLA'
  if (tech) specs['Технология'] = tech

  if (/болт\s*\/\s*конус/i.test(n)) specs['Клеммы'] = 'болт/конус'
  else if (/\bболт/i.test(n)) specs['Клеммы'] = 'болт'

  if (/\bASIA\b/i.test(n) || /\d+D\d+[LR]\b/.test(n)) specs['Типоразмер'] = 'Азия (JIS)'
  else if (dims) specs['Типоразмер'] = 'Европа'

  return specs
}

function parseWiper(name) {
  const n = name.replace(NBSP, ' ')
  const specs = {}

  if (/бескаркасн/i.test(n)) specs['Тип'] = 'бескаркасная'
  else if (/каркасн/i.test(n)) specs['Тип'] = 'каркасная'
  else if (/гибридн/i.test(n)) specs['Тип'] = 'гибридная'
  else if (/зимн/i.test(n)) specs['Тип'] = 'зимняя'
  else if (/рессорн/i.test(n)) specs['Тип'] = 'бескаркасная'

  // length: prefer the cm value ("55 см" / "55 cm"), else mm, else convert inches
  const cm = n.match(/(\d{2,3})\s*(?:см|cm)\b/i)
  const mm = n.match(/(\d{3})\s*мм\b/i)
  const inch = n.match(/(\d{2})\s*["”“]/)
  if (cm) specs['Длина, мм'] = String(Number(cm[1]) * 10)
  else if (mm) specs['Длина, мм'] = mm[1]
  else if (inch) specs['Длина, мм'] = String(Math.round(Number(inch[1]) * 25.4))
  if (inch) specs['Длина, дюйм'] = inch[1]

  specs['Расположение'] = /задн/i.test(n) ? 'заднее' : 'переднее'

  if (/всесезон/i.test(n)) specs['Сезон'] = 'всесезонная'
  else if (/зимн/i.test(n)) specs['Сезон'] = 'зимняя'

  const ad = n.match(/(\d{1,2})\s*(?:адаптер|переходник)/i)
  if (ad) specs['Переходников в комплекте'] = ad[1]

  return specs
}

// brand fallback from the product name when the 1C brand property is empty
const WIPER_BRANDS = ['Goodyear', 'SKYWAY', 'ClimAir', 'Finwhale', 'FINWHALE', 'ALCA', 'OSAWA', 'AUTOPROFI', 'ClearVision', 'Bosch', 'Denso', 'Valeo', 'Trico', 'Masuma']
const BATTERY_BRANDS = ['COUGAR', 'АКТЕХ', 'АКТЕX', 'MUTLU', 'TOTACHI', 'TITAN', 'TYUMEN', 'Тюмень', 'ЗВЕРЬ', 'BOSCH', 'VARTA', 'EXIDE', 'TAB', 'DELKOR', 'ZDF', 'AKOM', 'АКОМ']

function brandFromName(name, list) {
  for (const b of list) {
    if (new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(name)) return b
  }
  return ''
}

function cleanName(raw) {
  let t = raw.replace(NBSP, ' ').replace(/\s+/g, ' ').trim()
  t = t.replace(/[\^#*]+\s*$/g, '').trim() // trailing 1C internal markers
  return t
}

// ---- main -----------------------------------------------------------------

function classify(name) {
  const low = name.toLowerCase()
  // accessories / consumables, not a battery or a blade — a trailing "(8 адаптеров)"
  // on a real blade must NOT trip this, so anchor the accessory words to the start
  if (/^(адаптер|резинк|комплект резинок|комплект адаптер|держатель|поводок)/i.test(low)) return null
  if (/пенн|очиститель стёкол|очиститель стекол/i.test(low)) return null
  if (/внешний|повербанк|power ?bank|\bмач\b/i.test(low)) return null // power banks
  if (/^аккумулятор\s+[a-zа-я0-9]/i.test(name)) return 'akkumulyatory'
  if (/щ[её]тка\s+стеклоочистител/i.test(low)) return 'stekloochistiteli'
  return null
}

async function main() {
  console.log(`Reading ${IMPORT_XML} ...`)
  const data = fs.readFileSync(IMPORT_XML, 'utf-8')
  console.log(`Reading ${OFFERS_XML} ...`)
  const offersData = fs.readFileSync(OFFERS_XML, 'utf-8')

  // brand value-id -> brand name, from the "Производитель" property dictionary
  const brandById = new Map()
  const propsSection = data.slice(data.indexOf('<Свойства>'), data.indexOf('</Свойства>') + 12)
  const brandBlock = propsSection.match(
    new RegExp(`<Свойство>\\s*<Ид>${BRAND_PROP}</Ид>([\\s\\S]*?)</Свойство>`),
  )
  if (brandBlock) {
    for (const v of brandBlock[1].matchAll(
      /<ИдЗначения>([^<]+)<\/ИдЗначения>\s*<Значение>([^<]*)<\/Значение>/g,
    )) {
      brandById.set(v[1], unescape(v[2]).trim())
    }
  }
  console.log(`${brandById.size} brand names in dictionary`)

  // offers: id -> { price, qty }
  const offers = new Map()
  for (const m of offersData.matchAll(/<Предложение>([\s\S]*?)<\/Предложение>/g)) {
    const block = m[1]
    const idm = block.match(/<Ид>([^<#]+)/)
    if (!idm) continue
    const pid = idm[1]
    let price = null
    for (const pm of block.matchAll(/<Цена>([\s\S]*?)<\/Цена>/g)) {
      const pb = pm[1]
      const tm = pb.match(/<ИдТипаЦены>([^<]+)<\/ИдТипаЦены>/)
      if (tm && tm[1] === RETAIL_PRICE_TYPE) {
        const vm = pb.match(/<ЦенаЗаЕдиницу>([^<]+)<\/ЦенаЗаЕдиницу>/)
        if (vm) price = parseFloat(vm[1])
      }
    }
    const qm = block.match(/<Количество>([^<]+)<\/Количество>/)
    offers.set(pid, { price, qty: qm ? parseFloat(qm[1]) : 0 })
  }
  console.log(`${offers.size} offers parsed`)

  const catalogSection = data.slice(data.indexOf('<Товары>'), data.indexOf('</Товары>') + 9)

  const products = []
  const usedImages = new Set()
  let skippedNoPrice = 0

  for (const m of catalogSection.matchAll(/<Товар>([\s\S]*?)<\/Товар>/g)) {
    const block = m[1]
    const pid = block.match(/<Ид>([^<]+)<\/Ид>/)?.[1]
    if (!pid) continue
    const rawName = block.match(/<Наименование>([^<]*)<\/Наименование>/)?.[1]
    if (!rawName) continue
    const name = cleanName(unescape(rawName))

    const categorySlug = classify(name)
    if (!categorySlug) continue

    const offer = offers.get(pid)
    if (!offer || !offer.price) {
      skippedNoPrice++
      continue
    }

    const sku = (block.match(/<Артикул>([^<]*)<\/Артикул>/)?.[1] || '').trim() || pid.slice(0, 8)

    const isBattery = categorySlug === 'akkumulyatory'
    let brand = ''
    const bm = block.match(
      new RegExp(`<ЗначенияСвойства>\\s*<Ид>${BRAND_PROP}<\\/Ид>\\s*<Значение>([^<]*)<\\/Значение>`),
    )
    if (bm && bm[1].trim()) brand = brandById.get(bm[1].trim()) || ''
    if (!brand) brand = brandFromName(name, isBattery ? BATTERY_BRANDS : WIPER_BRANDS)
    if (/^(no brand|нет бренда|без бренда)$/i.test(brand.trim())) brand = ''

    const images = [...block.matchAll(/<Картинка>([^<]+)<\/Картинка>/g)].map((x) => x[1].trim())
    images.forEach((img) => usedImages.add(img))

    const descM = block.match(/<Описание>([\s\S]*?)<\/Описание>/)
    const description = descM ? unescape(descM[1]).trim().replace(/\n{3,}/g, '\n\n').slice(0, 1000) : ''

    const specs = isBattery ? parseBattery(name) : parseWiper(name)

    // 1C descriptions for batteries are a tab-delimited spec sheet — fill gaps the
    // name doesn't cover (terminal type especially: most are "стандартные", only
    // large ones болт/конус, and the name only ever mentions the latter).
    if (isBattery && description) {
      const term = description.match(/Клеммы\s*\t\s*([^\n\t]+)/i)
      if (term && !specs['Клеммы']) {
        const t = term[1].trim().toLowerCase()
        if (/стандарт/.test(t)) specs['Клеммы'] = 'стандартные'
        else if (/болт.*конус|конус.*болт/.test(t)) specs['Клеммы'] = 'болт/конус'
        else if (/тонк|asia|азия/.test(t)) specs['Клеммы'] = 'тонкие (Азия)'
      }
      if (!specs['Пусковой ток, А']) {
        const cc = description.match(/Пусковой ток[^\t\n]*\t\s*(\d{3,4})/i)
        if (cc) specs['Пусковой ток, А'] = cc[1]
      }
    }

    const qty = offer.qty
    let stock = 'in_stock'
    let deliveryDays = 0
    if (qty <= 0) {
      stock = 'order'
      deliveryDays = 5
    } else if (qty <= 3) {
      stock = 'low_stock'
      deliveryDays = 1
    }

    products.push({
      id: pid,
      sku,
      title: name,
      brand,
      categorySlug,
      images: images.map((img) => `/img/products/${img.replace('import_files/', '')}`),
      price: Math.round(offer.price),
      stock,
      deliveryDays,
      description,
      specs,
    })
  }

  const byCat = (slug) => products.filter((p) => p.categorySlug === slug)
  console.log(
    `\nParsed: ${byCat('akkumulyatory').length} batteries, ${byCat('stekloochistiteli').length} wipers ` +
      `(skipped ${skippedNoPrice} without retail price)`,
  )

  if (DRY) {
    for (const slug of ['akkumulyatory', 'stekloochistiteli']) {
      console.log(`\n===== ${slug} =====`)
      for (const p of byCat(slug)) {
        console.log(`  ${p.price}₽  ${p.stock.padEnd(9)}  ${JSON.stringify(p.specs)}  | ${p.title}`)
      }
    }
    // spec coverage report
    for (const slug of ['akkumulyatory', 'stekloochistiteli']) {
      const rows = byCat(slug)
      const keys = {}
      rows.forEach((p) => Object.keys(p.specs).forEach((k) => (keys[k] = (keys[k] || 0) + 1)))
      console.log(`\n${slug} attribute coverage (of ${rows.length}):`)
      Object.entries(keys).forEach(([k, c]) => console.log(`  ${k}: ${c}`))
    }
    console.log('\n--dry-run: no DB writes, no image copy.')
    return
  }

  // ---- copy images ----
  let copied = 0
  let missing = 0
  fs.mkdirSync(IMG_OUT_DIR, { recursive: true })
  for (const img of usedImages) {
    const rel = img.replace('import_files/', '')
    const src = path.join(IMG_SRC_DIR, rel)
    const dst = path.join(IMG_OUT_DIR, rel)
    if (!fs.existsSync(src)) {
      missing++
      continue
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    if (!fs.existsSync(dst)) fs.copyFileSync(src, dst)
    copied++
  }
  console.log(`Images: ${copied} copied/present, ${missing} missing on disk`)

  // ---- DB ----
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  try {
    for (const c of CATEGORIES) {
      const count = byCat(c.slug).length
      await pool.query(
        `INSERT INTO categories (id, slug, title, image, icon, product_count, source)
         VALUES ($1,$2,$3,$4,$5,$6,'manual')
         ON CONFLICT (id) DO UPDATE SET slug=$2, title=$3, image=$4, icon=$5, product_count=$6, source='manual'`,
        [c.id, c.slug, c.title, `/img/placeholders/${c.icon}.svg`, c.icon, count],
      )
    }

    for (const p of products) {
      await pool.query(
        `INSERT INTO products (id, sku, title, brand, category_slug, images, price, currency, stock,
           delivery_days, is_original, compatible_vehicle_ids, description, specs, analog_skus, source, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'RUB',$8,$9,false,'[]',$10,$11,'[]','manual',now())
         ON CONFLICT (id) DO UPDATE SET sku=$2, title=$3, brand=$4, category_slug=$5, images=$6, price=$7,
           stock=$8, delivery_days=$9, description=$10, specs=$11, source='manual', updated_at=now()`,
        [
          p.id, p.sku, p.title, p.brand, p.categorySlug, JSON.stringify(p.images), p.price,
          p.stock, p.deliveryDays, p.description, JSON.stringify(p.specs),
        ],
      )
    }

    const ids = products.map((p) => p.id)
    const removed = await pool.query(
      `DELETE FROM products
       WHERE source = 'manual' AND category_slug = ANY($1) AND NOT (id = ANY($2))
       RETURNING id, title`,
      [CATEGORIES.map((c) => c.slug), ids],
    )
    if (removed.rowCount) {
      console.log(`Removed ${removed.rowCount} stale rows:`)
      removed.rows.forEach((r) => console.log(`  - ${r.title}`))
    }

    console.log(`\nUpserted ${products.length} products into ${CATEGORIES.length} categories.`)
  } finally {
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
