import { Router } from 'express'
import { lookupWmi, decodeModelYear } from './wmiTable.js'
import { one, query, many } from './db.js'
import { ravenolDecodeVin } from './ravenolVinDecoder.js'
import { groupIntoFamilies, planOilKit } from './oilKit.js'
import { CUSTOMER_WAREHOUSES } from './warehouses.js'

// cars-base.ru: a Russian car-market database (marks/models/generations), updated regularly —
// far more relevant here than US-only sources (has domestic brands like ВАЗ/Lada and current
// Chinese-market entrants like "212" that a US database would never carry). Free /full endpoint
// covers marks+models with no key; the paid tier additionally has per-configuration photos and
// full generation/modification data, not used here.
const CATALOG_URL = 'https://api.cars-base.ru/full'

// Small emergency fallback if cars-base.ru is ever unreachable — not the primary data path.
const FALLBACK_MAKES = ['Lada (ВАЗ)', 'Toyota', 'Kia', 'Hyundai', 'Volkswagen', 'BMW', 'Chery', 'Haval', 'Geely']
const FALLBACK_MODELS = {
  'Lada (ВАЗ)': ['Vesta', 'Granta', 'Niva Legend', 'Niva Travel', 'Largus', 'XRAY'],
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const photoCache = new Map()
let catalogCache = null

// Wikimedia's API rate-limits anonymous/no-User-Agent requests much more aggressively than
// identified ones (their own 429 body points at this — "You are making too many requests...
// contact bot-traffic@wikimedia.org", hit repeatedly testing this file from this VPS's shared
// IP). A proper identifying UA is their documented best practice, not optional politeness — this
// was silently causing getPhoto()'s Wikidata fallback to fail under any real load, which is very
// plausibly why vehicle photos on /vin-search were reported as not loading at all.
const FETCH_USER_AGENT = 'SportAvto35/1.0 (https://avto.komissarovka.ru; vehicle catalog & VIN lookup)'

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': FETCH_USER_AGENT }, signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`upstream_${res.status}`)
  return res.json()
}

async function loadCatalog() {
  if (catalogCache && Date.now() - catalogCache.at < CACHE_TTL_MS) return catalogCache

  const json = await fetchJson(CATALOG_URL)
  const byName = new Map()
  const makes = []
  for (const mark of json.data ?? []) {
    const name = mark.name?.trim()
    if (!name) continue
    const models = [...new Set((mark.models ?? []).map((m) => m.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'))
    byName.set(name.toLowerCase(), models)
    makes.push(name)
  }
  makes.sort((a, b) => a.localeCompare(b, 'ru'))

  catalogCache = { byName, makes, at: Date.now() }
  return catalogCache
}

export async function getMakes() {
  try {
    return (await loadCatalog()).makes
  } catch {
    return FALLBACK_MAKES
  }
}

export async function getModels(make) {
  try {
    return (await loadCatalog()).byName.get(make.toLowerCase()) ?? []
  } catch {
    return FALLBACK_MODELS[make] ?? []
  }
}

// RAVENOL's own vehicle-silhouette/logo images, hosted at ws.ravenol.su and keyed by the numeric
// ids baked into modification_url's own path segments — e.g.
// "/1-cars/94-changan/8942-alsvin/202737-alsvin-14/": 94 = brand id, 8942 = model id. Confirmed
// against the live page's own <meta property="og:image"> for two different brands/models
// (Changan Alsvin id 8942, Toyota Camry XV80 id 201388) — both matched exactly — so this needs no
// extra request to ravenol.ru at all, just a regex over modification_url, which we already have
// scraped into ravenol_fitment_raw (see scripts/scrape_ravenol_fitment.mjs).
function ravenolIdFromUrl(url, segmentIndex) {
  const segment = url.split('/').filter(Boolean)[segmentIndex]
  return segment?.match(/^(\d+)-/)?.[1] ?? null
}

async function ravenolBrandLogo(ravenolBrand) {
  if (!ravenolBrand) return null
  try {
    const row = await one(`SELECT modification_url FROM ravenol_fitment_raw WHERE brand = $1 LIMIT 1`, [ravenolBrand])
    const id = row && ravenolIdFromUrl(row.modification_url, 1)
    return id ? `https://ws.ravenol.su/uploads/brands/${id}.png` : null
  } catch {
    return null
  }
}

async function ravenolModelPhoto(make, model) {
  try {
    const row = await one(`SELECT modification_url FROM ravenol_fitment_raw WHERE brand = $1 AND full_title ILIKE $2 LIMIT 1`, [
      make.toLowerCase(),
      `%${model}%`,
    ])
    const id = row && ravenolIdFromUrl(row.modification_url, 2)
    return id ? `https://ws.ravenol.su/uploads/models/${id}.png` : null
  } catch {
    return null
  }
}

// Openly-licensed photos, safe to display on a commercial site (unlike raw image-search results
// or manufacturer press photos of unclear licensing). RAVENOL's own catalog is tried first — it's
// a single party we already trust and have real scraped data from, and it happens to cover
// exactly the manufacturers NHTSA/Wikidata are weakest on (Chinese-in-Russia and domestic brands
// — this business's real fleet). Wikidata/Commons is the fallback for whatever RAVENOL doesn't
// carry. `model` is optional — a bare make still returns a representative marque photo, used when
// the WMI fallback (below) only identified a manufacturer and never had a model to look up; pass
// `ravenolBrand` (the exact slug in our own `brand` column — see wmiTable.js) when known, since a
// cars-base.ru-cased make string ("Lada (ВАЗ)") won't match RAVENOL's own lowercase-Latin slugs.
// Our own catalog names models with a trailing generation marker ("X-Trail II", "Camry седан
// VII", "Golf хэтчбек VI" — see cars-base.ru's own convention) that Wikidata's model-series
// entities usually aren't titled with — confirmed live: searching "Nissan X-Trail II" returns
// zero results, while "Nissan X-Trail" matches Q1135638 with a real photo. Strips the numeral and
// (if present) the one Cyrillic body-type word right before it, so a second, broader search can
// still find the model series even when the exact generation phrasing doesn't exist on Wikidata.
function stripGenerationSuffix(model) {
  return model
    .replace(/\s+[IVXLCDM]{1,5}$/i, '')
    .replace(/\s+[а-яё]+$/i, '')
    .trim()
}

async function wikidataPhoto(query) {
  try {
    const search = await fetchJson(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=en&type=item&format=json&limit=1`,
    )
    const id = search.search?.[0]?.id
    if (!id) return null
    const entityData = await fetchJson(`https://www.wikidata.org/wiki/Special:EntityData/${id}.json`)
    const filename = entityData.entities?.[id]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value
    return filename ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}?width=800` : null
  } catch {
    return null // leave url null — frontend falls back to the generic placeholder
  }
}

export async function getPhoto(make, model, ravenolBrand) {
  const query = [make, model].filter(Boolean).join(' ')
  const key = query.toLowerCase()
  const cached = photoCache.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.url

  // Our own catalog spells Lada as "Lada (ВАЗ)" (see wmiTable.js's comment — needed verbatim for
  // cars-base.ru fitment matching), but neither RAVENOL's brand column nor Wikidata know that
  // spelling — confirmed live: searching "Lada (ВАЗ) Priora" finds nothing, "Lada Priora" matches
  // Wikidata's real LADA Priora entry. Strip a trailing parenthetical for external lookups only;
  // the un-stripped `make` is still what's used for the cache key and everywhere else.
  const searchMake = make.replace(/\s*\([^)]*\)\s*$/, '').trim() || make

  let url = model ? await ravenolModelPhoto(searchMake, model) : await ravenolBrandLogo(ravenolBrand ?? searchMake.toLowerCase())

  if (!url) url = await wikidataPhoto([searchMake, model].filter(Boolean).join(' '))

  if (!url && model) {
    const coreModel = stripGenerationSuffix(model)
    if (coreModel && coreModel.toLowerCase() !== model.toLowerCase()) {
      url = await wikidataPhoto([searchMake, coreModel].filter(Boolean).join(' '))
    }
  }

  photoCache.set(key, { url, at: Date.now() })
  return url
}

const KNOWN_ACRONYMS = new Set(['BMW', 'GMC', 'JAC', 'FAW', 'GAC', 'AMG'])

function titleCase(raw) {
  const upper = raw.toUpperCase()
  if (KNOWN_ACRONYMS.has(upper)) return upper
  return raw
    .toLowerCase()
    .split(/([\s-])/)
    .map((part) => (part === ' ' || part === '-' ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('')
}

// NHTSA returns makes in ALL CAPS ("FORD"); prefer the catalog's own casing when it knows the
// make (matches what the make/model dropdowns show) and only fall back to title-casing.
async function resolveMakeName(rawMake) {
  try {
    const catalog = await loadCatalog()
    const match = catalog.makes.find((m) => m.toLowerCase() === rawMake.toLowerCase())
    if (match) return match
  } catch {
    // fall through to title-casing
  }
  return titleCase(rawMake)
}

// vin-01.ru's /checks/<vin> page is a free, unauthenticated, non-JS-rendered (server-side
// <noscript> block, no captcha) VIN lookup — confirmed real (not a fabricated placeholder) by
// testing a known-good VIN (matched NHTSA's own Ford Focus answer) and a random garbage VIN
// (correctly returned no make/model, unlike RAVENOL's static-table behavior). Crucially it knows
// domestic brands NHTSA is blind to — real test: XTA210990YXXXXXXX -> "ВАЗ 21099", год 2000.
// robots.txt explicitly disallows /api/, /captcha/, /ownerReport/ but NOT /checks/ — this path is
// deliberately left crawlable (it's their free SEO-facing teaser in front of a paid full report),
// so this isn't circumventing anything. See project-sportavto35-vin-search memory for the story.
async function vin01Fallback(vin) {
  let html
  try {
    const res = await fetch(`https://vin-01.ru/checks/${encodeURIComponent(vin)}`, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    html = await res.text()
  } catch {
    return null
  }

  const combined = html.match(/Марка\s*\/\s*модель:\s*([^<]+)</)?.[1]?.trim()
  if (!combined) return null
  const year = html.match(/Год выпуска:\s*(\d{4})/)?.[1]

  // "ВАЗ 21099" / "FORD FOCUS" — split the combined string into a known make (matched against
  // our own catalog, longest-prefix-wins so "Land Rover" beats "Land") plus whatever's left as
  // the model. "ВАЗ" is the old Soviet plant name still used for pre-2000s Lada VINs — normalize
  // it to cars-base.ru's actual catalog spelling "Lada (ВАЗ)" (confirmed live — plain "Lada" does
  // NOT exist in their data, which silently zeroed out every fitment match attempt for years; see
  // wmiTable.js's XTA comment) so fitment matching (keyed on the catalog's make spelling) actually
  // works.
  let make
  let model
  // NB: JS regex \b is ASCII-word-boundary only and silently fails to match after Cyrillic
  // letters (з isn't a "word" char to it) — use an explicit whitespace/end check instead.
  if (/^ваз(\s|$)/i.test(combined)) {
    make = 'Lada (ВАЗ)'
    model = combined.replace(/^ваз\s*/i, '').trim() || undefined
  } else {
    try {
      const catalog = await loadCatalog()
      const lower = combined.toLowerCase()
      let bestMatch = null
      for (const m of catalog.makes) {
        if (lower.startsWith(m.toLowerCase() + ' ') || lower === m.toLowerCase()) {
          if (!bestMatch || m.length > bestMatch.length) bestMatch = m
        }
      }
      if (bestMatch) {
        make = bestMatch
        model = combined.slice(bestMatch.length).trim() || undefined
      }
    } catch {
      // catalog unreachable — fall through without a make rather than guess
    }
  }
  if (!make) return null

  return { make, model, year: year ? Number(year) : undefined }
}

// NHTSA vPIC only knows vehicles registered for sale/import in the US — systematically blind to
// ВАЗ/Lada, УАЗ, ГАЗ and most Chinese-in-Russia brands, which is exactly this business's real
// customer fleet. When it can't decode, fall back to a self-hosted WMI table (manufacturer +
// assembly city only, never model/year/engine) rather than returning nothing — see wmiTable.js.
//
// Deliberately does NOT search the open internet for the VIN itself: a raw-VIN web search mostly
// turns up salvage-auction or classifieds pages that happen to contain the string, with no
// guarantee it's actually this car — showing a wrong make/model/photo would risk pointing a
// customer at the wrong parts. A generic marque photo (openly-licensed, via getPhoto) is the safe
// version of "at least show something": it never claims to be THIS car, only the manufacturer.
async function wmiFallback(vin) {
  const hit = lookupWmi(vin)
  if (!hit) return null
  const year = decodeModelYear(vin)
  // getPhoto tries RAVENOL's own brand logo first (hit.ravenolBrand — the exact slug in our
  // scraped data), falling back to the hand-verified Wikidata disambiguation query
  // (hit.photoQuery) only for brands RAVENOL doesn't carry (see wmiTable.js).
  const photo = await getPhoto(hit.photoQuery ?? hit.make, '', hit.ravenolBrand)
  return {
    make: hit.make,
    year,
    photo,
    partial: true,
    note: `Определён только производитель${year ? ` и год выпуска` : ''} (${hit.city}) — модель уточните вручную`,
  }
}

// Real customer vehicles from this business's own 1C, imported via scripts/import_vin_1c_lookup.mjs
// (see project-sportavto35-vin-search memory) — checked FIRST, before any external decoder. A
// known real customer's own VIN beats guessing every time, and this is the only source that
// actually covers domestic brands (2268 real Lada VINs with real models — Vesta/Granta/Kalina/
// Largus/etc. — vs. the WMI table's make-only guess or vin-01.ru's third-party lookup).
async function vin1cFallback(vin) {
  const row = await one('SELECT make, model, year FROM vin_lookup_1c WHERE vin = $1', [vin.trim().toUpperCase()])
  if (!row || !row.make) return null
  return { make: row.make, model: row.model || undefined, year: row.year ?? undefined }
}

// NHTSA's DriveType field is free-text-ish ("4x2", "FWD/Front-Wheel Drive", "AWD/All-Wheel Drive"
// all appear in the wild) — match on substrings rather than an exact map.
function translateDriveType(raw) {
  if (!raw) return undefined
  const s = raw.toLowerCase()
  if (s.includes('awd') || s.includes('all-wheel') || s.includes('4x4') || s.includes('4wd')) return 'Полный'
  if (s.includes('fwd') || s.includes('front-wheel') || s.includes('4x2')) return 'Передний'
  if (s.includes('rwd') || s.includes('rear-wheel')) return 'Задний'
  return raw
}

// Only the handful of body classes actually common in this business's real customer fleet —
// anything unrecognized falls through to NHTSA's own (English) text rather than guessing.
const BODY_CLASS_RU = {
  'sedan/saloon': 'Седан',
  sedan: 'Седан',
  'hatchback/liftback/notchback': 'Хэтчбек',
  hatchback: 'Хэтчбек',
  'station wagon (wagon)': 'Универсал',
  wagon: 'Универсал',
  coupe: 'Купе',
  convertible: 'Кабриолет',
  'sport utility vehicle (suv)': 'Внедорожник',
  'pickup': 'Пикап',
  minivan: 'Минивэн',
  van: 'Фургон',
}
function translateBodyClass(raw) {
  if (!raw) return undefined
  return BODY_CLASS_RU[raw.toLowerCase()] ?? raw
}

// RAVENOL's own oil-fitment catalog (scraped with their permission — see
// scripts/scrape_ravenol_fitment.mjs and project-sportavto35-vin-search memory) turns out to
// double as a real generation/modification database: every full_title follows the pattern
// "Масло для <Brand> <Model>, <CHASSIS CODE(S)> <Model repeated> <displacement> <fuel/trim>
// <2WD|4WD|4x4|quattro> (<power>) (<engine code(s)>) (<generation codes>) (год выпуска с YYYY по
// YYYY|н.в.)". Neither NHTSA (blind to most European/domestic-market VINs) nor vin-01.ru (make/
// model/year only) give body/engine/drivetrain data for those cars — this fills that gap using
// data we already have, no new scraping needed. Verified against a real reference (Opel Mokka,
// VIN XUUJB7D51DXXXXXXX): RAVENOL's own "Opel Mokka, J13 Mokka 1.8 2WD (103 кВт) ... год выпуска
// с 2012 по н.в." matches the real car's actual chassis code (J13) and generation window exactly.
// `to: null` means RAVENOL said "по н.в." (open-ended) — deliberately NOT defaulted to the
// current year here, so callers can tell "RAVENOL says open" apart from "we derived a bound"
// (see computeEffectiveGenerationRanges below, and project-sportavto35-vin-search memory for why
// that distinction matters: RAVENOL's raw data has ZERO rows with an explicit end year — every
// single one of 27,087 rows says "по н.в.", including long-superseded generations like Opel Mokka
// J13, which real-world ended production in 2016 when the X generation replaced it).
export function parseRavenolYearRange(fullTitle) {
  const m = fullTitle.match(/год выпуска с (\d{4}) по (?:(\d{4})|н\.?в\.?)/i)
  if (!m) return null
  return { from: Number(m[1]), to: m[2] ? Number(m[2]) : null }
}

// Derived normalization — NEVER mutates ravenol_fitment_raw, computed fresh from it every call.
// Groups the already brand+model-name-matched rows (siblings of the same nameplate — "Mokka"
// matches J13/X/II alike) by RAVENOL's own `model` slug, which reliably identifies one real
// generation (confirmed: every J13 modification shares model="mokka-j13", every X shares
// "mokka-x", etc. — the slug IS the generation key, no separate nameplate-detection needed).
//
// Rule (open-ended generations only): if a generation's raw range is open ("по н.в.") AND a later
// generation of the same nameplate has a strictly later start year, cap this generation's
// effective_to at (later generation's start - 1). Never touches a generation with an explicit end
// year (RAVENOL has none today, but the logic stays correct if that ever changes), and never caps
// using a later START within the SAME generation (a trim added a couple of years in doesn't end
// the generation) — only cross-generation (different `model` slug) comparisons count.
// Ties (two generations starting the same year) are left alone rather than guessing which is
// "later" — comparing with strictly-greater avoids ever producing effective_to < effective_from.
export function computeEffectiveGenerationRanges(rows) {
  const byModel = new Map() // ravenol model slug -> { from, to (null = open) }
  for (const r of rows) {
    const range = parseRavenolYearRange(r.full_title)
    if (!range) continue
    const existing = byModel.get(r.model)
    if (!existing) {
      byModel.set(r.model, { from: range.from, to: range.to })
    } else {
      existing.from = Math.min(existing.from, range.from)
      // Group stays open only if EVERY row in it is open; one explicit end doesn't override
      // another row's open-ended claim within the same generation (rare/inconsistent scrape data
      // shouldn't silently close a generation that's genuinely still open elsewhere).
      if (existing.to !== null && range.to !== null) existing.to = Math.max(existing.to, range.to)
      else if (range.to === null) existing.to = null
    }
  }

  // Real car generations don't turn over inside a year or two — but RAVENOL's own `model` slug
  // isn't always exactly "one real generation": found by auditing the full table (see
  // audit_ravenol_generation_ranges.mjs) that some nameplates (e.g. Audi TT's FV chassis) get
  // split into several slugs by body style/trim (coupe/roadster/RS...) that all start within a
  // year of each other — without this guard, one sibling would wrongly cap another down to a
  // near-zero-length window (tt-8n capped to a single year by tt-roadster-8n starting 12 months
  // later, when both are really the same 1998–2006 generation). Only a gap of at least
  // MIN_GENERATION_GAP_YEARS counts as "this must be a genuinely later generation" — closer
  // candidates are skipped in favor of a later one that clears the gap, or left open if none does.
  const MIN_GENERATION_GAP_YEARS = 2
  const generations = [...byModel.entries()].map(([model, r]) => ({ model, ...r })).sort((a, b) => a.from - b.from)
  const effective = new Map() // model slug -> { effectiveFrom, effectiveTo (null = still open) }
  for (let i = 0; i < generations.length; i++) {
    const gen = generations[i]
    let effectiveTo = gen.to
    if (effectiveTo === null) {
      const next = generations.find((g) => g.from - gen.from >= MIN_GENERATION_GAP_YEARS)
      if (next) effectiveTo = next.from - 1
    }
    effective.set(gen.model, { effectiveFrom: gen.from, effectiveTo })
  }
  return effective
}

// Chassis codes sit between the first comma and the repeated model name ("Opel Mokka, J13 Mokka
// 1.8..." -> "J13"). Multi-model shared-platform pages ("Audi A6, S6, RS6, 4G2/4G5 A6...") make
// this noisier — validated against a strict alnum/slash shape afterwards so junk is dropped
// rather than shown as if it were a real code.
function extractChassisCode(fullTitle, model) {
  const escaped = model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = fullTitle.match(new RegExp(`,\\s*(.+?)\\s+${escaped}\\b`, 'i'))
  if (!m) return null
  const candidate = m[1].trim()
  return /^[A-Za-z0-9]{1,5}([\s/]+[A-Za-z0-9]{1,5}){0,4}$/.test(candidate) ? candidate : null
}

function driveTypeFromText(text) {
  if (/4wd|4x4|quattro|awd/i.test(text)) return 'Полный'
  if (/2wd|fwd/i.test(text)) return 'Передний'
  return undefined
}

async function ravenolVehicleInfo(make, model, year) {
  if (!make || !model) return null
  let rows
  try {
    rows = await many(`SELECT model, full_title, engine, displacement FROM ravenol_fitment_raw WHERE brand = $1 AND full_title ILIKE $2`, [
      make.toLowerCase(),
      `%${model}%`,
    ])
  } catch {
    return null
  }
  if (!rows.length) return null

  // Prefer rows from the generation whose EFFECTIVE year range actually contains the decoded
  // year (a model name like "Mokka" spans three unrelated RAVENOL generations — J13/X/II, all of
  // which RAVENOL marks "по н.в." — see computeEffectiveGenerationRanges for why raw ranges alone
  // would wrongly let a 2020 car match the long-superseded J13). Falls back to every row for the
  // model if we don't have a year to filter by, or nothing matched.
  let scoped = rows
  if (year) {
    const effectiveRanges = computeEffectiveGenerationRanges(rows)
    const inRange = rows.filter((r) => {
      const eff = effectiveRanges.get(r.model)
      if (!eff) return false
      return year >= eff.effectiveFrom && (eff.effectiveTo === null || year <= eff.effectiveTo)
    })
    if (inRange.length) scoped = inRange
  }

  let bodyCode
  const engineOptions = []
  const seen = new Set()
  for (const r of scoped) {
    if (!bodyCode) bodyCode = extractChassisCode(r.full_title, model) ?? undefined
    const displacement = r.displacement || undefined
    const powerMatch = r.full_title.match(/\((\d+)\s*кВт\)/)
    const power = powerMatch ? `${powerMatch[1]} кВт` : undefined
    const drive = driveTypeFromText(r.full_title)
    const key = `${displacement}|${power}|${drive}`
    if ((displacement || power) && !seen.has(key)) {
      seen.add(key)
      engineOptions.push({ displacement, power, driveType: drive })
    }
  }
  if (!bodyCode && !engineOptions.length) return null
  return { bodyCode, engineOptions: engineOptions.slice(0, 8) }
}

function cacheRowToResult(row) {
  return {
    make: row.make,
    model: row.model || undefined,
    year: row.year ?? undefined,
    engine: row.engine || undefined,
    transmission: row.transmission || undefined,
    transmissionSpeeds: row.transmission_speeds ?? undefined,
    bodyType: row.body_type || undefined,
    trim: row.trim || undefined,
    doors: row.doors ?? undefined,
    driveType: row.drive_type || undefined,
    plant: row.plant || undefined,
    bodyCode: row.body_code || undefined,
    engineOptions: row.engine_options ?? undefined,
    photo: row.photo || undefined,
  }
}

// Persists every VIN this site decodes (own-1C, NHTSA, vin-01.ru, RAVENOL alike) into our own
// growing database, RAVENOL body/engine enrichment included — a repeat lookup of the same VIN
// resolves entirely from here with no outbound request and no re-scan of ravenol_fitment_raw.
async function saveToCache(vin, result, source) {
  await query(
    `INSERT INTO vin_decode_cache (vin, make, model, year, engine, transmission, transmission_speeds, body_type, trim, doors, drive_type, plant, body_code, engine_options, photo, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (vin) DO UPDATE SET
       make = EXCLUDED.make, model = EXCLUDED.model, year = EXCLUDED.year, engine = EXCLUDED.engine,
       transmission = EXCLUDED.transmission, transmission_speeds = EXCLUDED.transmission_speeds,
       body_type = EXCLUDED.body_type, trim = EXCLUDED.trim, doors = EXCLUDED.doors,
       drive_type = EXCLUDED.drive_type, plant = EXCLUDED.plant, body_code = EXCLUDED.body_code,
       engine_options = EXCLUDED.engine_options, photo = EXCLUDED.photo, source = EXCLUDED.source, decoded_at = now()`,
    [
      vin.trim().toUpperCase(),
      result.make,
      result.model ?? null,
      result.year ?? null,
      result.engine ?? null,
      result.transmission ?? null,
      result.transmissionSpeeds ?? null,
      result.bodyType ?? null,
      result.trim ?? null,
      result.doors ?? null,
      result.driveType ?? null,
      result.plant ?? null,
      result.bodyCode ?? null,
      result.engineOptions ? JSON.stringify(result.engineOptions) : null,
      result.photo ?? null,
      source,
    ],
  ).catch(() => {}) // best-effort — a cache-write failure shouldn't break the decode response
}

// Merges RAVENOL-derived body code / engine options (see ravenolVehicleInfo above) into a decode
// result that already has make+model — additive only, never overwrites fields another source
// already filled in. A no-op when the make/model isn't found in RAVENOL's catalog.
async function enrichWithRavenol(result) {
  if (!result?.make || !result?.model) return result
  const rav = await ravenolVehicleInfo(result.make, result.model, result.year)
  return rav ? { ...result, ...rav } : result
}

export async function decodeVin(vin) {
  try {
    const own = await vin1cFallback(vin)
    if (own) {
      // vin_lookup_1c (real customer data) never carries engine info — it's just make/model/
      // year/plate from 1C's own contragent records. Ask RAVENOL's live decoder too when engine
      // is missing, so a known customer's own car isn't stuck without engine/displacement just
      // because our own import never captured it. make/model/year from vin1c stay authoritative
      // (real customer data) — RAVENOL only fills gaps, never overwrites what vin1c already has.
      let result = own
      if (!result.engine) {
        // Checked first so a repeat lookup of the same car reuses whatever RAVENOL gave us last
        // time instead of hitting their live decoder again on every single request.
        const cachedEnrichment = await one('SELECT engine, drive_type, photo FROM vin_decode_cache WHERE vin = $1', [vin.trim().toUpperCase()])
        if (cachedEnrichment?.engine) {
          result = { ...result, engine: cachedEnrichment.engine, driveType: result.driveType ?? cachedEnrichment.drive_type, photo: result.photo ?? cachedEnrichment.photo }
        } else {
          const ravenol = await ravenolDecodeVin(vin).catch(() => null)
          if (ravenol) {
            result = {
              ...result,
              engine: ravenol.engine,
              year: result.year ?? ravenol.year,
              driveType: result.driveType ?? ravenol.driveType,
              photo: result.photo ?? ravenol.photo,
            }
          }
        }
      }
      const enriched = await enrichWithRavenol(result)
      await saveToCache(vin, enriched, 'vin1c')
      return enriched
    }

    // Accumulating cache of every VIN this site has ever decoded (own-1C included) — checked
    // before re-hitting NHTSA/vin-01.ru/ravenol_fitment_raw, so a VIN this site has seen before
    // (repeat customer, or the same car looked up from both /vin-search and the garage wizard)
    // resolves entirely from our own DB, no outbound request or re-scan needed.
    const cached = await one('SELECT * FROM vin_decode_cache WHERE vin = $1', [vin.trim().toUpperCase()])
    if (cached) return cacheRowToResult(cached)

    const json = await fetchJson(`https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/${encodeURIComponent(vin)}?format=json`)
    const r = json.Results?.[0]
    if (!r || !r.Make) {
      const vin01 = await vin01Fallback(vin)
      if (vin01) {
        const enriched = await enrichWithRavenol(vin01)
        await saveToCache(vin, enriched, 'vin01')
        return enriched
      }
      // RAVENOL's own authenticated VIN decoder (ravenolVinDecoder.js — a real decoder API,
      // distinct from enrichWithRavenol/ravenolVehicleInfo below, which only enriches a make+model
      // already known from elsewhere against our own scraped oil-fitment data). Tried here because
      // it fills exactly the gap NHTSA and vin-01.ru leave: Chinese-in-Russia and domestic brands.
      const ravenol = await ravenolDecodeVin(vin).catch(() => null)
      if (ravenol) {
        const enriched = await enrichWithRavenol({ ...ravenol, make: await resolveMakeName(ravenol.make) })
        await saveToCache(vin, enriched, 'ravenol')
        return enriched
      }
      return await wmiFallback(vin)
    }
    const engineParts = [
      r.DisplacementL ? `${r.DisplacementL} л` : null,
      r.EngineCylinders ? `${r.EngineCylinders} цил.` : null,
      r.FuelTypePrimary ?? null,
      r.EngineHP ? `${r.EngineHP} л.с.` : null,
    ]
      .filter(Boolean)
      .join(', ')
    const transmissionMap = { Automatic: 'AT', Manual: 'MT', CVT: 'CVT' }
    const result = {
      make: await resolveMakeName(r.Make),
      model: r.Model || undefined,
      year: r.ModelYear ? Number(r.ModelYear) : undefined,
      engine: engineParts || undefined,
      transmission: transmissionMap[r.TransmissionStyle] ?? undefined,
      transmissionSpeeds: r.TransmissionSpeeds ? Number(r.TransmissionSpeeds) : undefined,
      bodyType: translateBodyClass(r.BodyClass),
      trim: r.Trim || undefined,
      doors: r.Doors ? Number(r.Doors) : undefined,
      driveType: translateDriveType(r.DriveType),
      plant: [r.PlantCity, r.PlantCountry].filter(Boolean).join(', ') || undefined,
    }
    const enriched = await enrichWithRavenol(result)
    await saveToCache(vin, enriched, 'nhtsa')
    return enriched
  } catch {
    return await wmiFallback(vin)
  }
}

export const vehicleCatalogRouter = Router()

vehicleCatalogRouter.get('/makes', async (req, res) => {
  res.json(await getMakes())
})

vehicleCatalogRouter.get('/models', async (req, res) => {
  const make = String(req.query.make ?? '')
  if (!make) return res.json([])
  res.json(await getModels(make))
})

vehicleCatalogRouter.get('/photo', async (req, res) => {
  const make = String(req.query.make ?? '')
  const model = String(req.query.model ?? '')
  if (!make || !model) return res.json({ url: null })
  res.json({ url: await getPhoto(make, model) })
})

vehicleCatalogRouter.get('/decode-vin/:vin', async (req, res) => {
  const result = await decodeVin(req.params.vin)
  res.json(result)
})

// ---- oil kit: VIN/vehicle -> compatible oils -> real buyable kit (server/src/oilKit.js) ----
//
// Deliberately still doesn't gate on SAE/ACEA ("WHERE viscosity = requiredViscosity") — that path
// was tried and shelved (see project-sportavto35-vin-search memory / the shadow-mode run comment
// in scripts/lib/oilSpecs.mjs: 274/897 false positives, because no authoritative per-engine
// requirement source exists). Compatibility here is still the existing, human-reviewed
// product_fitment link (OEM-approval-code matched by RAVENOL or added by hand) — this layer only
// adds "how many of which can size, from where" on top of an already-approved match. SAE/ACEA/API
// are returned as information, not used to filter.
async function oemLabels(codes) {
  if (!codes.length) return new Map()
  const rows = await many('SELECT id, canonical_label FROM oem_approval_codes WHERE id = ANY($1)', [codes])
  return new Map(rows.map((r) => [r.id, r.canonical_label]))
}

const OIL_KIT_MAX_RESULTS = 5

async function buildOilKitResponse(make, model, requiredVolumeL) {
  const rows = await many(
    `SELECT p.id, p.sku, p.title, p.brand, p.price, p.images, s.sae, s.acea, s.api, s.oem_approvals, pf.confidence
     FROM product_fitment pf
     JOIN products p ON p.id = pf.product_id
     JOIN product_oil_specs s ON s.product_id = p.id
     WHERE pf.make = $1 AND p.category_slug = 'masla-motornye'`,
    [make],
  )
  if (!rows.length) return { vehicle: { make, model }, requiredVolumeL, recommended: [], alternatives: [] }

  const productIds = rows.map((r) => r.id)
  const stockRows = await many(
    'SELECT product_id, warehouse_key, warehouse_name, stock FROM product_stock_by_warehouse WHERE product_id = ANY($1)',
    [productIds],
  )
  const stockByProduct = new Map()
  for (const s of stockRows) {
    if (!stockByProduct.has(s.product_id)) stockByProduct.set(s.product_id, [])
    stockByProduct.get(s.product_id).push(s)
  }

  const allCodes = [...new Set(rows.flatMap((r) => r.oem_approvals ?? []))]
  const labelById = await oemLabels(allCodes)

  const shopIds = [...new Set(Object.values(CUSTOMER_WAREHOUSES).map((w) => w.shopId))]
  const shopRows = shopIds.length ? await many('SELECT id, name FROM shops WHERE id = ANY($1)', [shopIds]) : []
  const customerShops = shopRows.map((s) => ({ shopId: s.id, name: s.name }))

  const withStock = rows.map((r) => {
    const rawStock = stockByProduct.get(r.id) ?? []
    const warehouseStocks = rawStock
      .filter((s) => CUSTOMER_WAREHOUSES[s.warehouse_key])
      .map((s) => ({
        warehouseKey: s.warehouse_key,
        warehouseName: s.warehouse_name,
        shopId: CUSTOMER_WAREHOUSES[s.warehouse_key].shopId,
        stock: Number(s.stock),
      }))
    // Customer-facing total only — the 3 mapped shops, not every raw 1C bucket (which includes
    // back-office/distribution warehouses like "ГЛАВНЫЙ СКЛАД" that hold real quantity but aren't
    // something a walk-in customer can actually be told "we have N of these").
    return { ...r, warehouseStocks, totalStock: warehouseStocks.reduce((sum, w) => sum + w.stock, 0) }
  })

  const families = groupIntoFamilies(withStock)

  const results = []
  for (const [, familyRows] of families) {
    const plan = planOilKit(requiredVolumeL, familyRows, customerShops)
    if (!plan.kit) continue
    // A family can only be one oil line — every SKU in it should carry the same fitment
    // confidence for this make, but if a manual admin edit ever left them split, be conservative:
    // the family is only 'certain' when every size in it is.
    const confidence = familyRows.every((r) => r.confidence === 'certain') ? 'certain' : 'questionable'
    const head = familyRows[0]
    results.push({
      confidence,
      brand: head.brand,
      title: head.title.replace(/\s*\d+(?:[.,]\d+)?\s*л\b.*$/i, '').trim(),
      sae: head.sae ?? undefined,
      acea: head.acea ?? [],
      api: head.api ?? [],
      oemApprovals: (head.oem_approvals ?? []).map((id) => ({ id, label: labelById.get(id) ?? id })),
      requiredVolumeL,
      packageVolumeL: plan.kit.totalVolumeL,
      packageCount: plan.kit.canCount,
      excessVolumeL: plan.kit.excessVolumeL,
      totalPrice: plan.kit.totalPrice,
      singleShopSourceable: plan.kit.singleShopSourceable,
      pickupShopId: plan.kit.pickupShopId,
      pickupShopName: plan.kit.pickupShopName,
      lines: plan.kit.lines.map((l) => {
        const sku = familyRows.find((r) => r.id === l.productId)
        return { productId: l.productId, sku: sku?.sku, unitVolumeL: l.unitVolumeL, quantity: l.quantity, unitPrice: l.unitPrice }
      }),
      perShopFeasibility: plan.perShopFeasibility,
      totalStock: familyRows.reduce((sum, r) => sum + r.totalStock, 0),
      image: head.images?.[0] ?? null,
      productUrl: `/product/${head.id}`,
    })
  }

  results.sort((a, b) => a.totalPrice - b.totalPrice)
  const recommended = results.filter((r) => r.confidence === 'certain').slice(0, OIL_KIT_MAX_RESULTS)
  const alternatives = results.filter((r) => r.confidence === 'questionable').slice(0, OIL_KIT_MAX_RESULTS)

  return { vehicle: { make, model }, requiredVolumeL, recommended, alternatives }
}

vehicleCatalogRouter.get('/oil-kit', async (req, res) => {
  const volume = Number(req.query.volume)
  const requiredVolumeL = Number.isFinite(volume) && volume > 0 ? volume : 4 // a clearly-labeled
  // default (most passenger-car engines land near here) — the frontend always shows this value
  // and lets the customer correct it, never presents it as an authoritative per-engine figure.

  let make = String(req.query.make ?? '')
  let model = String(req.query.model ?? '')
  const vin = String(req.query.vin ?? '')
  if (!make && vin) {
    const decoded = await decodeVin(vin)
    if (!decoded?.make) return res.status(404).json({ error: 'vin_not_decoded' })
    make = decoded.make
    model = decoded.model ?? ''
  }
  if (!make) return res.status(400).json({ error: 'make_or_vin_required' })

  res.json(await buildOilKitResponse(make, model, requiredVolumeL))
})
