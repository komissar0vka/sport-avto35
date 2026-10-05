// Scrapes podbor.ravenol.ru's own fitment catalog (brand -> model -> modification -> recommended
// motor oil / transmission oil / coolant + their approval codes + engine info + compatible
// filters) into `ravenol_fitment_raw`. RAVENOL gave explicit written permission for this
// (deputy director + IT whitelisted the office LAN's outbound IP so requests aren't
// rate-limited/banned) — see project-sportavto35-vin-search memory for the story.
//
// Must be run with a SOCKS5 proxy up on 127.0.0.1:1080 tunneled through the office box, so
// requests actually leave from the whitelisted IP:
//   sshpass -p <pw> ssh -N -D 1080 -p <port> root@<jump-host>   (creds: server/secrets/glpi_office_vm.txt)
// Requests go through `curl` (not fetch) specifically so --socks5-hostname is trivial and DNS
// resolves via the proxy too (avoids leaking the real resolution / using this VPS's own IP for DNS).
//
// Crawls ~247 brands x their models x their modifications (thousands of leaf pages) — fetches
// run with bounded concurrency (CONCURRENCY below) to keep this from taking days; still paced
// (bounded, not fired all at once) out of courtesy even though we're authorized. Only writes to
// `ravenol_fitment_raw` (raw scraped data); matching that against our own product catalog is a
// separate later pass.
//
// IMPORTANT: this file's `main()` runs on import as a side effect (no guard) — never `import()`
// this module to unit-test a helper function, it will kick off the real crawl. Test helpers by
// copy-pasting them into a throwaway `node --input-type=module -e "..."` snippet instead (bit us
// once already: an accidental `import()` during a parsing sanity-check fired the whole crawl).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'
import { extractDisplacement } from './lib/ravenolParsing.mjs'

const execFileAsync = promisify(execFile)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const BASE = 'https://podbor.ravenol.ru'
const CONCURRENCY = 12
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchHtml(url, retries = 2) {
  try {
    const { stdout } = await execFileAsync('curl', ['-s', '--max-time', '15', '--socks5-hostname', '127.0.0.1:1080', '-A', 'Mozilla/5.0', url], {
      maxBuffer: 1024 * 1024 * 20,
    })
    return stdout
  } catch (err) {
    if (retries > 0) {
      await sleep(800)
      return fetchHtml(url, retries - 1)
    }
    console.error(`  ! failed to fetch ${url}: ${err.message}`)
    return ''
  }
}

// Bounded-concurrency map — runs `fn` over `items` with at most CONCURRENCY in flight.
async function mapPool(items, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker))
  return results
}

function extractLinks(html, pattern) {
  const set = new Set()
  for (const m of html.matchAll(pattern)) set.add(m[0])
  return [...set]
}

// Modification pages nest 3 deep under the brand link, e.g.
// /1-cars/306-lada/1203-vesta/204650-16-2wd-.../ — match links that are exactly one segment
// deeper than the page we're on, not links back up to parents or sideways to other brands.
function childLinks(html, parentPath) {
  const escaped = parentPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`href="(${escaped}[0-9]+-[a-z0-9-]*/)"`, 'g')
  return extractLinks(html, re).map((h) => h.match(/href="([^"]+)"/)[1])
}

// Generic fluid section: "Моторное масло" / "Трансмиссионное масло" / "Охлаждающая жидкость" all
// share the same markup — an <h5> heading, then "Одобрено производителем:"/"Соответствие
// требованиям:" paragraphs of approval-code links, then a "Купить Online" link naming the actual
// RAVENOL product. There can be more than one <h5> with the same text further down the page (saw
// this for Vesta — likely per-trim variant) so this scans the WHOLE page and merges every match,
// not just the first.
function extractFluidSection(html, headingText) {
  let productName
  const approvals = new Set()
  let searchFrom = 0
  const heading = `<h5>${headingText}</h5>`
  while (true) {
    const idx = html.indexOf(heading, searchFrom)
    if (idx === -1) break
    searchFrom = idx + heading.length
    const window = html.slice(idx, idx + 6000)
    if (!productName) {
      const buyLink = window.match(/shop\.ravenol\.ru\/([a-z0-9-]+)\/\?from_choise_model/)
      if (buyLink) productName = buyLink[1].replace(/^(motornoe-maslo|maslo-akpp|antifriz)-/, '').replace(/-/g, ' ').trim()
    }
    const approvedBlock = window.match(/Одобрено производителем:<\/b>.*?<\/p>/s)?.[0] ?? ''
    const conformsBlock = window.match(/Соответствие требованиям:<\/b>.*?<\/p>/s)?.[0] ?? ''
    for (const m of (approvedBlock + conformsBlock).matchAll(/\/search\/\?q=([^']+)'[^>]*>([^<]+)<\/a>/g)) {
      approvals.add(m[2].trim())
    }
  }
  return { productName, approvals: [...approvals] }
}

// Filter cards (oil/air/cabin) live in a different markup shape near the top of the page:
// <div class="filters_engine_group-category" data-filters_cat_id="oil|air|salon"> ... <h6><a
// ...>TITLE</a></h6> ... — can repeat (saw two "oil"/"air"/"salon" blocks on one Vesta page,
// apparently per sub-variant), so this collects across all occurrences and dedupes.
function extractFilters(html) {
  const cats = { oil: new Set(), air: new Set(), salon: new Set() }
  const catRe = /data-filters_cat_id="(oil|air|salon)"/g
  const markers = [...html.matchAll(catRe)].map((m) => ({ cat: m[1], idx: m.index }))
  for (const [i, { cat, idx }] of markers.entries()) {
    const end = markers[i + 1]?.idx ?? idx + 4000
    const window = html.slice(idx, Math.min(end, idx + 4000))
    for (const m of window.matchAll(/<h6><a[^>]*>([^<]+)<\/a><\/h6>/g)) {
      cats[cat].add(m[1].trim())
    }
  }
  return { oilFilters: [...cats.oil], airFilters: [...cats.air], cabinFilters: [...cats.salon] }
}

function parseModificationPage(html) {
  const titleMatch = html.match(/<title>([^<]+)<\/title>/)
  const fullTitle = titleMatch ? titleMatch[1].replace(/\s*\|\s*Подбор RAVENOL\s*$/, '').trim() : undefined
  const displacement = extractDisplacement(fullTitle)
  let engine
  if (fullTitle) {
    for (const m of fullTitle.matchAll(/\(([^)]+)\)/g)) {
      const g = m[1]
      if (/[A-Za-zА-Яа-я]/.test(g) && !/кВт/.test(g) && !/год выпуска/.test(g)) {
        engine = g.trim()
        break
      }
    }
  }

  const oil = extractFluidSection(html, 'Моторное масло')
  const transmission = extractFluidSection(html, 'Трансмиссионное масло')
  const coolant = extractFluidSection(html, 'Охлаждающая жидкость')
  const filters = extractFilters(html)

  return { fullTitle, displacement, engine, oil, transmission, coolant, filters }
}

// A dropped/idle pg connection over a multi-hour run otherwise crashes the whole process (an
// unhandled 'error' event on the pool, separate from any query's own try/catch) — killed a
// previous run partway through brand 30/247. Swallow it here; pool.query() below retries its own
// connection acquisition anyway.
function guardPool(pool) {
  pool.on('error', (err) => console.error(`  ! pool idle-client error (ignored): ${err.message}`))
}

async function saveRow(pool, params, retries = 3) {
  try {
    await pool.query(
      `INSERT INTO ravenol_fitment_raw
         (id, brand, model, modification, modification_url, oil_product_name, approvals, full_title, engine, displacement,
          transmission_oil_product, transmission_approvals, coolant_product, coolant_approvals, oil_filters, air_filters, cabin_filters)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (modification_url) DO UPDATE SET
         oil_product_name=$6, approvals=$7, full_title=$8, engine=$9, displacement=$10,
         transmission_oil_product=$11, transmission_approvals=$12, coolant_product=$13, coolant_approvals=$14,
         oil_filters=$15, air_filters=$16, cabin_filters=$17, scraped_at=now()`,
      params,
    )
  } catch (err) {
    if (retries > 0) {
      await sleep(1000)
      return saveRow(pool, params, retries - 1)
    }
    console.error(`  ! failed to save ${params[4]}: ${err.message}`)
  }
}

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
  guardPool(pool)
  const startedAt = Date.now()

  const carsHtml = await fetchHtml(`${BASE}/1-cars/`)
  const brandPaths = extractLinks(carsHtml, /href="(\/1-cars\/[0-9]+-[a-z0-9-]+\/)"/g).map((h) => h.match(/href="([^"]+)"/)[1])
  console.log(`Found ${brandPaths.length} brands, concurrency=${CONCURRENCY}`)

  // Resume support: a previous run crashed mid-brand (dropped pg connection) after hours of
  // progress. START_INDEX (0-based) skips already-completed brands instead of redoing everything
  // — set it to the crashed brand's 0-based index to redo just that one onward.
  const startIndex = Number(process.env.START_INDEX ?? 0)

  let totalMods = 0
  let totalSaved = 0

  for (const [bi, brandPath] of brandPaths.entries()) {
    if (bi < startIndex) continue
    const brandSlug = brandPath.split('/').filter(Boolean).pop()
    const brandName = brandSlug.replace(/^\d+-/, '')
    const brandHtml = await fetchHtml(`${BASE}${brandPath}`)
    const modelPaths = childLinks(brandHtml, brandPath)

    const modelResults = await mapPool(modelPaths, async (modelPath) => {
      const modelHtml = await fetchHtml(`${BASE}${modelPath}`)
      return childLinks(modelHtml, modelPath)
    })
    const allModPaths = modelResults.flat()
    console.log(`[${bi + 1}/${brandPaths.length}] ${brandName}: ${modelPaths.length} models, ${allModPaths.length} modifications`)
    totalMods += allModPaths.length

    await mapPool(allModPaths, async (modPath) => {
      const modHtml = await fetchHtml(`${BASE}${modPath}`)
      const p = parseModificationPage(modHtml)
      const hasAnything =
        p.oil.productName || p.oil.approvals.length || p.transmission.productName || p.coolant.productName || p.filters.oilFilters.length
      if (!hasAnything) return
      const modelSlug = modPath.split('/').filter(Boolean).slice(-2, -1)[0]
      const modelName = modelSlug.replace(/^\d+-/, '')
      await saveRow(pool, [
        randomUUID(),
        brandName,
        modelName,
        modPath.split('/').filter(Boolean).pop(),
        modPath,
        p.oil.productName ?? null,
        JSON.stringify(p.oil.approvals),
        p.fullTitle ?? null,
        p.engine ?? null,
        p.displacement ?? null,
        p.transmission.productName ?? null,
        JSON.stringify(p.transmission.approvals),
        p.coolant.productName ?? null,
        JSON.stringify(p.coolant.approvals),
        JSON.stringify(p.filters.oilFilters),
        JSON.stringify(p.filters.airFilters),
        JSON.stringify(p.filters.cabinFilters),
      ])
      totalSaved++
    })

    const elapsedMin = ((Date.now() - startedAt) / 60000).toFixed(1)
    console.log(`  -> running total: ${totalMods} modifications seen, ${totalSaved} saved, ${elapsedMin} min elapsed`)
  }

  console.log(`DONE. ${totalSaved} modification rows saved across ${brandPaths.length} brands.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
