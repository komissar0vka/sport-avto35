// Fills the "no OEM approval code in our own 1C text" gap for MOTUL products by scraping each
// product's real spec page directly from motul.com (official manufacturer site, en-US catalog —
// no anti-bot/geo-block hit here, unlike podbor.ravenol.ru, so no proxy needed). Writes raw
// "OEM Approvals"/"OEM Performances" text into product_manufacturer_specs, keyed to our product
// row; match_ravenol_fitment.mjs reads it alongside title/description to extract codes from.
//
// Matching our 1C product titles to motul.com's catalog: our titles are the manufacturer's own
// product line name plus 1C packaging/pack-size noise (e.g. "MOTUL 8100 ECO-LITE 0W-20
// (100%синт) SN/CF,GF-6A 5л масло моторное (4)"), and motul.com's H1 is just the clean line name
// ("MOTUL 8100 ECO-LITE 0W-20") — so match by checking the normalized motul.com name is a
// substring of the normalized 1C title, not exact equality.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const SITEMAP = 'https://www.motul.com/sitemaps/en-US/sitemap.xml'

function normalize(s) {
  return s
    .toUpperCase()
    .replace(/[Ё]/g, 'Е')
    // keep '+' meaningful (e.g. "ECO-CLEAN" vs "ECO-CLEAN+" are different products with different
    // ACEA classes) — stripping it as punctuation caused a false substring match between them.
    .replace(/[^A-ZА-Я0-9+]+/g, ' ')
    .trim()
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`${res.status} for ${url}`)
  return res.text()
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  console.log('Fetching motul.com en-US product catalog...')
  const sitemapXml = await fetchText(SITEMAP)
  const productUrls = [...new Set([...sitemapXml.matchAll(/<loc>(https:\/\/www\.motul\.com\/en-US\/products\/\d+)<\/loc>/g)].map((m) => m[1]))]
  console.log(`${productUrls.length} product pages found`)

  const catalog = [] // { url, name, normName, approvalsText }
  let fetched = 0
  for (const url of productUrls) {
    let html
    try {
      html = await fetchText(url)
    } catch (err) {
      console.error(`  ! failed ${url}: ${err.message}`)
      continue
    }
    const h1 = html.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1]?.replace(/<[^>]+>/g, '').trim()
    if (!h1) continue
    const parts = []
    for (const m of html.matchAll(
      /<span class="SingleProperty_title__D4kFo">(OEM Approvals|OEM Performances)<\/span><span class="SingleProperty_item__eArBK"><span class="">([^<]+)<\/span>/g,
    )) {
      parts.push(m[2])
    }
    if (parts.length === 0) continue // no approval data on this page, nothing useful to store
    catalog.push({ url, name: h1, normName: normalize(h1), approvalsText: parts.join(', ') })
    fetched++
    if (fetched % 20 === 0) console.log(`  ...${fetched}/${productUrls.length} pages scraped`)
  }
  console.log(`${catalog.length} motul.com products have extractable approval data`)
  // Longest name first, so e.g. "8100 ECO-LITE 0W-20" doesn't shadow a longer variant name that
  // happens to start the same way.
  catalog.sort((a, b) => b.normName.length - a.normName.length)

  const { rows: products } = await pool.query(`SELECT id, title FROM products WHERE brand = 'MOTUL'`)
  console.log(`${products.length} MOTUL products in our catalog`)

  let matched = 0
  for (const p of products) {
    const normTitle = normalize(p.title)
    const hit = catalog.find((c) => normTitle.includes(c.normName))
    if (!hit) continue
    await pool.query(
      `INSERT INTO product_manufacturer_specs (product_id, source, source_url, approvals_text)
       VALUES ($1, 'motul', $2, $3)
       ON CONFLICT (product_id) DO UPDATE SET source_url = $2, approvals_text = $3, scraped_at = now()`,
      [p.id, hit.url, hit.approvalsText],
    )
    matched++
  }
  console.log(`DONE. ${matched}/${products.length} of our MOTUL products matched to a motul.com spec page.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
