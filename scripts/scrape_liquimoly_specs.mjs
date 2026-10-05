// Same purpose as scrape_motul_specs.mjs (see that file's header) but for LIQUI MOLY, whose own
// site (liquimoly.ru) has an even richer per-product "Допуск:"/"Соответствие:" bullet list than
// motul.com — scraped directly, no proxy needed. Writes into product_manufacturer_specs.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const SITEMAP = 'https://liquimoly.ru/sitemap-iblock-15.xml'
// Passenger-car motor-oil categories only — skip transmission/ATF (different code family, not yet
// covered by match_ravenol_fitment.mjs's OEM_FAMILIES) and non-automotive lines (boat/moto/garden).
const CATEGORIES = [
  'motornye-masla-dlya-legkovykh-avtomobiley-i-lyegkikh-gruzovikov',
  'spetsialnye-masla-top-tec',
  'spetsialnye-masla-special-tec',
  'spetsialnye-masla-langzeit',
  'universalnye-masla-leichtlauf',
  'universalnye-masla-optimal',
  'universalnye-masla-synthoil',
  'universalnye-masla',
  'firmennye-masla-moligen',
  'firmennye-masla-mos2',
  'firmennye-masla',
  'dolivochnye-masla',
  'dolivochnye-masla1',
]

function normalize(s) {
  return s
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[^A-ZА-Я0-9+]+/g, ' ')
    .trim()
}

// liquimoly.ru's own H1 is a full descriptive Russian name ("Синтетическое моторное масло Top Tec
// 4200 5W-30 New Generation"), not just the bare product line the way motul.com's was — doesn't
// share a prefix with our 1C title ("LIQUI MOLY TOP TEC 4200 5W-30 ...") so a plain substring check
// never matches. Strip the generic filler words first so what's left is just the line name +
// viscosity, which IS a substring of our title.
// JS \b is ASCII-only (word = [A-Za-z0-9_]) and never matches around Cyrillic letters, so a regex
// with \b silently failed to strip the Cyrillic noise words — token-split instead.
const NOISE = new Set(['NS', 'LIQUI', 'MOLY', 'NEW', 'GENERATION', 'СИНТЕТИЧЕСКОЕ', 'СИНТЕТИЧЕСКИЙ', 'ПОЛУСИНТЕТИЧЕСКОЕ', 'МИНЕРАЛЬНОЕ', 'МОТОРНОЕ', 'МАСЛО'])
function coreName(normalized) {
  const tokens = normalized.split(' ').filter((t) => !NOISE.has(t))
  // liquimoly.ru's H1 also trails with pack size ("... 5W 30 1Л") which our 1C titles put
  // elsewhere in the string (after spec codes, not right after viscosity) — breaking the
  // contiguous-substring check. The product's real identity ends at the viscosity grade, so cut
  // there and drop everything after (pack size, "New Generation", etc).
  for (let i = 0; i < tokens.length - 1; i++) {
    if (/^\d+W$/.test(tokens[i]) && /^\d+$/.test(tokens[i + 1])) return tokens.slice(0, i + 2).join(' ')
  }
  return tokens.join(' ').trim()
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`${res.status} for ${url}`)
  return res.text()
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

  console.log('Fetching liquimoly.ru product catalog sitemap...')
  const sitemapXml = await fetchText(SITEMAP)
  const catPattern = CATEGORIES.join('|')
  const productUrls = [
    ...new Set(
      [...sitemapXml.matchAll(new RegExp(`<loc>(https://liquimoly\\.ru/catalog/(?:${catPattern})/[a-z0-9-]+/)</loc>`, 'g'))].map((m) => m[1]),
    ),
  ]
  console.log(`${productUrls.length} candidate product pages`)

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
    const dopuskIdx = html.indexOf('id="collapseDopusk"')
    if (dopuskIdx === -1) continue
    // No nested <div> inside this block (plain bullet text) — capture from the end of this div's
    // own opening tag to its own closing </div>, not "between the next two </div> tags" (which,
    // since there's only one </div> here, matched an unrelated later pair and yielded nothing).
    const textMatch = html.slice(dopuskIdx).match(/id="collapseDopusk"[^>]*>([\s\S]*?)<\/div>/)
    const raw = textMatch ? textMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''
    if (!raw) continue
    const normName = coreName(normalize(h1))
    if (!normName) continue
    catalog.push({ url, name: h1, normName, approvalsText: raw })
    fetched++
    if (fetched % 40 === 0) console.log(`  ...${fetched}/${productUrls.length} pages scraped`)
  }
  console.log(`${catalog.length} liquimoly.ru products have extractable approval data`)
  catalog.sort((a, b) => b.normName.length - a.normName.length)

  const { rows: products } = await pool.query(`SELECT id, title FROM products WHERE brand = 'Liqui Moly'`)
  console.log(`${products.length} Liqui Moly products in our catalog`)

  let matched = 0
  for (const p of products) {
    const normTitle = normalize(p.title)
    const hit = catalog.find((c) => normTitle.includes(c.normName))
    if (!hit) continue
    await pool.query(
      `INSERT INTO product_manufacturer_specs (product_id, source, source_url, approvals_text)
       VALUES ($1, 'liquimoly', $2, $3)
       ON CONFLICT (product_id) DO UPDATE SET source_url = $2, approvals_text = $3, scraped_at = now()`,
      [p.id, hit.url, hit.approvalsText],
    )
    matched++
  }
  console.log(`DONE. ${matched}/${products.length} of our Liqui Moly products matched to a liquimoly.ru spec page.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
