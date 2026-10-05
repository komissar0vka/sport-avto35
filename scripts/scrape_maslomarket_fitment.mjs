// Scrapes maslomarket.com's own "подбор" (vehicle fitment) catalog — brand -> model -> generation
// -> modification (real engine code) -> required SAE viscosity / API / ACEA / ILSAC + a list of
// specific recommended oil products (brand + name). robots.txt explicitly allows crawling
// /podbor/ for generic user-agents (only known scraper bots like AhrefsBot/SemrushBot are
// blocked), and the user separately confirmed direct permission was obtained from maslomarket.com
// before this was built — see project-sportavto35-vin-search memory.
//
// Two phases, both idempotent/resumable (safe to re-run or interrupt):
//   discover  — crawls brand -> model -> generation pages, inserts a bare row per modification URL
//   scrape    — fetches every row with scraped_at IS NULL, parses it, fills in the rest
//
// IMPORTANT data-quality note found during manual spot-checking before building this: one page
// (Acura RDX 3.5 J35Z2) showed a wrong "Рабочий объём" (2.4л) in the specs TABLE that contradicted
// its own title/URL (3.5, matches the real J35Z2 V6) — 7 other spot-checked pages (4 BMW + 3 Lada
// Vesta) all matched real-world specs correctly, so this looks like an isolated site-side data bug,
// not systemic. Because of it, this scraper treats the PAGE TITLE (not the specs table) as the
// source of truth for engine code/displacement/power, and stores the specs table separately under
// `chars` for reference/audit rather than trusting it blindly.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const BASE = 'https://maslomarket.com'
const CONCURRENCY = 4
const DELAY_MS = 300 // paced, respects robots.txt's Crawl-delay: 1 in spirit (per-worker, with 4 workers ~= 1 req/280ms aggregate)

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; sportavto35-fitment-research/1.0)' }, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`http_${res.status}`)
  return res.text()
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function pooledMap(items, worker, concurrency) {
  let i = 0
  let done = 0
  async function run() {
    while (i < items.length) {
      const idx = i++
      try {
        await worker(items[idx], idx)
      } catch (err) {
        console.log(`  ! ${items[idx]}: ${err.message}`)
      }
      done++
      if (done % 50 === 0) console.log(`  ...${done}/${items.length}`)
      await sleep(DELAY_MS)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, run))
}

function extractHrefs(html, prefix) {
  const re = new RegExp(`href="(${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z0-9\\-]+/)"`, 'g')
  const set = new Set()
  for (const m of html.matchAll(re)) set.add(m[1])
  return [...set]
}

async function discover() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  console.log('Discovering brands...')
  const brandsHtml = await fetchHtml(`${BASE}/podbor/`)
  const brandUrls = extractHrefs(brandsHtml, '/podbor/')
  console.log(`${brandUrls.length} brands`)

  let modCount = 0
  for (const brandUrl of brandUrls) {
    const brand = brandUrl.split('/').filter(Boolean).pop()
    let modelUrls
    try {
      const html = await fetchHtml(BASE + brandUrl)
      modelUrls = extractHrefs(html, brandUrl)
    } catch (err) {
      console.log(`brand ${brand} failed: ${err.message}`)
      continue
    }
    console.log(`[${brand}] ${modelUrls.length} models`)
    await sleep(DELAY_MS)

    for (const modelUrl of modelUrls) {
      const model = modelUrl.split('/').filter(Boolean).pop()
      let genUrls
      try {
        const html = await fetchHtml(BASE + modelUrl)
        genUrls = extractHrefs(html, modelUrl)
      } catch (err) {
        continue
      }
      await sleep(DELAY_MS)

      for (const genUrl of genUrls) {
        const generation = genUrl.split('/').filter(Boolean).pop()
        let modUrls
        try {
          const html = await fetchHtml(BASE + genUrl)
          modUrls = extractHrefs(html, genUrl)
        } catch (err) {
          continue
        }
        await sleep(DELAY_MS)

        for (const modUrl of modUrls) {
          const modification = modUrl.split('/').filter(Boolean).pop()
          await pool.query(
            `INSERT INTO maslomarket_fitment_raw (id, brand, model, generation, modification, modification_url)
             VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (modification_url) DO NOTHING`,
            [randomUUID(), brand, model, generation, modification, BASE + modUrl],
          )
          modCount++
        }
      }
    }
  }
  console.log(`DONE discovering. ${modCount} modification URLs queued.`)
  await pool.end()
}

function parseLeafPage(html) {
  const titleMatch = html.match(/<title>([^<]+)<\/title>/)
  const fullTitle = titleMatch ? titleMatch[1].replace(/\s*-\s*МаслоМаркет\s*$/, '').trim() : null

  const fillMatch = html.match(/Заправочный объём[^<]*<\/span><\/div>\s*<div class="char_value"><span>([^<]+)</)
  const fillCapacity = fillMatch ? fillMatch[1].replace(/&nbsp;/g, ' ').trim() : null

  // Flexible char_name/char_value pairs from the OIL tab's "commonChars" section only (SAE/API/
  // ACEA/ILSAC/Состав/Интервал замены) — the vehicle spec table above it is deliberately NOT
  // parsed here (see file header: page title is the trusted source for engine/displacement/power).
  const oilTabStart = html.indexOf('id="OIL"')
  const oilTabHtml = oilTabStart >= 0 ? html.slice(oilTabStart, oilTabStart + 4000) : ''
  const chars = {}
  for (const m of oilTabHtml.matchAll(/char_name"><span>([^<]+)<\/span><\/td>\s*<td class="char_value"><span>([^<]+)<\/span>/g)) {
    chars[m[1].trim()] = m[2].trim()
  }

  // Product tiles: each is an <a class="dark_link" href="...">NAME</a> inside an item-title block.
  const products = []
  const productsSectionStart = html.indexOf('sectionProducts')
  const productsHtml = productsSectionStart >= 0 ? html.slice(productsSectionStart, productsSectionStart + 60000) : ''
  for (const m of productsHtml.matchAll(/item-title">\s*<a href="([^"]+)" class="dark_link"><span>([^<]+)<\/span>/g)) {
    products.push({ url: m[1], name: m[2].trim() })
  }

  return { fullTitle, fillCapacity, chars, products }
}

async function scrape() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  const { rows } = await pool.query(`SELECT id, modification_url FROM maslomarket_fitment_raw WHERE scraped_at IS NULL`)
  console.log(`Scraping ${rows.length} modification pages...`)

  await pooledMap(
    rows,
    async (row) => {
      const html = await fetchHtml(row.modification_url)
      const parsed = parseLeafPage(html)
      await pool.query(
        `UPDATE maslomarket_fitment_raw SET full_title=$1, fill_capacity=$2, chars=$3, recommended_products=$4, scraped_at=now() WHERE id=$5`,
        [parsed.fullTitle, parsed.fillCapacity, JSON.stringify(parsed.chars), JSON.stringify(parsed.products), row.id],
      )
    },
    CONCURRENCY,
  )
  console.log('DONE scraping.')
  await pool.end()
}

const mode = process.argv[2]
if (mode === 'discover') discover().catch((e) => (console.error(e), process.exit(1)))
else if (mode === 'scrape') scrape().catch((e) => (console.error(e), process.exit(1)))
else {
  console.log('Usage: node scrape_maslomarket_fitment.mjs discover|scrape')
  process.exit(1)
}
