import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// A real, working VIN decoder — discovered live 2026-08-31 by reverse-engineering
// shop.ravenol.ru's own "по VIN" search widget (its JS calls POST /getvinsearch/ with a JSON
// body and a CSRF header, not the GET-with-?vin= shape one would guess from the UI). Confirmed
// against several real customer VINs from vin_lookup_1c (Haval Jolion, etc.) and against
// LS4ASE2E1RXXXXXXX — a VIN nothing else in this file's decode chain could resolve — which came
// back as a full Changan UNI-S (CS55 Plus), 2024, JL473ZQ7 1.5T. This is exactly the gap NHTSA
// (US-market-blind) and vin-01.ru (thin on Chinese/domestic) leave open, which is why it's tried
// as a real fallback source below rather than just a one-off lookup.
//
// RAVENOL gave this business explicit written permission to use their site programmatically (see
// scripts/scrape_ravenol_fitment.mjs's header) — this reuses that same standing account
// (server/secrets/ravenol_account.txt), not a new arrangement. The response's own
// `personal_limit_state` field implies some quota exists; real quota size is unknown, so this
// stays a *fallback* (only reached once vin1c/cache/NHTSA/vin01 have all already failed) rather
// than a primary source hit on every request — natural real-visitor volume, not a crawl.
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BASE = 'https://shop.ravenol.ru'

function loadCredentials() {
  try {
    const raw = readFileSync(path.join(__dirname, '..', 'secrets', 'ravenol_account.txt'), 'utf-8')
    const email = raw.match(/email:\s*(.+)/)?.[1]?.trim()
    const password = raw.match(/password:\s*(.+)/)?.[1]?.trim()
    return email && password ? { email, password } : null
  } catch {
    return null
  }
}

// In-memory only — re-logs in on every server restart, which is fine given login is cheap (two
// requests) and infrequent (long-lived remember-me cookie, ~1 month, normally outlives a restart
// cycle anyway). `loginPromise` dedupes concurrent callers racing to log in at once.
let session = null // { cookie: string, csrf: string }
let loginPromise = null

function cookieHeaderFrom(res, existing = '') {
  const jar = new Map()
  for (const part of existing.split('; ')) {
    if (!part) continue
    const eq = part.indexOf('=')
    if (eq > 0) jar.set(part.slice(0, eq), part.slice(eq + 1))
  }
  for (const setCookie of res.headers.getSetCookie?.() ?? []) {
    const [pair] = setCookie.split(';')
    const eq = pair.indexOf('=')
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

async function login() {
  const creds = loadCredentials()
  if (!creds) return null

  const getRes = await fetch(`${BASE}/login/`, { signal: AbortSignal.timeout(10000) })
  const cookieAfterGet = cookieHeaderFrom(getRes)

  const postRes = await fetch(`${BASE}/login/`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieAfterGet },
    body: new URLSearchParams({ login: creds.email, password: creds.password, wa_auth_login: '1', remember: '1' }),
    signal: AbortSignal.timeout(10000),
  })
  const cookie = cookieHeaderFrom(postRes, cookieAfterGet)
  const csrf = cookie.match(/(?:^|; )_csrf=([^;]+)/)?.[1]
  if (!csrf || postRes.status !== 302) return null // login didn't actually succeed

  return { cookie, csrf }
}

async function ensureSession() {
  if (session) return session
  if (!loginPromise) loginPromise = login().finally(() => (loginPromise = null))
  session = await loginPromise
  return session
}

const FUEL_RU = { GASOLINE: 'бензин', DIESEL: 'дизель', HYBRID: 'гибрид', ELECTRIC: 'электро', LPG: 'газ' }

function buildEngineText(vinData) {
  const parts = []
  if (vinData.engine_volume) parts.push(`${(Number(vinData.engine_volume) / 1000).toFixed(1)} л`)
  if (vinData.engine_type) parts.push(FUEL_RU[vinData.engine_type] ?? vinData.engine_type)
  if (vinData.engine) parts.push(vinData.engine)
  return parts.join(', ') || undefined
}

// One search call, handling the async decode job RAVENOL runs server-side: a first response can
// come back "WAIT" (still decoding) before settling on "OK"/"EMPTY"/"ERROR" — same polling loop
// their own frontend does, capped so a stuck job can't hang this request indefinitely.
async function search(vin, cookie, csrf) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`${BASE}/getvinsearch/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrf, Cookie: cookie },
      body: JSON.stringify({ q: vin, isCache: null }),
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return null
    const json = await res.json()
    if (json.status !== 'ok') return null
    const status = json.data?.decoding_status
    if (status === 'OK') return json.data
    if (status === 'WAIT') {
      await new Promise((r) => setTimeout(r, 1000))
      continue
    }
    return null // EMPTY, ERROR, or unrecognized
  }
  return null
}

export async function ravenolDecodeVin(vin) {
  let s = await ensureSession()
  if (!s) return null

  let data = await search(vin, s.cookie, s.csrf).catch(() => null)
  if (!data) {
    // Could be a genuinely empty result, or a session that quietly died server-side — re-login
    // once and retry rather than assume the worst on the first failure.
    session = null
    s = await ensureSession()
    if (!s) return null
    data = await search(vin, s.cookie, s.csrf).catch(() => null)
  }

  const vd = data?.vin_data
  if (!vd?.brand) return null

  const type = data.types?.[0]
  return {
    make: vd.brand,
    model: vd.model || undefined,
    year: vd.year ? Number(vd.year) : undefined,
    engine: buildEngineText(vd),
    driveType: vd.transmission_wd || undefined,
    photo: type?.image || vd.brand_image || undefined,
  }
}
