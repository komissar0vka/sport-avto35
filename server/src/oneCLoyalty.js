// Live lookups against trade_cop's OData (physical loyalty card + points balance) — assumes
// the persistent SSH tunnel (onec-tunnel.service, scripts/run_onec_tunnel.sh) is up on
// 127.0.0.1:8016. See project-sportavto35-loyalty-cr memory for how this was found/verified.
//
// READ-ONLY against 1C — only ever GET.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function parseKeyValueFile(file) {
  const text = fs.readFileSync(file, 'utf-8')
  const out = {}
  for (const line of text.split('\n')) {
    const m = line.match(/^(\w+):\s*(.+)$/)
    if (m) out[m[1]] = m[2].trim()
  }
  return out
}

const onec = parseKeyValueFile(path.join(__dirname, '..', 'secrets', 'onec_odata.txt'))
const TRADE_COP_BASE = 'http://127.0.0.1:8016/trade_cop/odata/standard.odata/'

function odataAuthHeader() {
  return { Authorization: 'Basic ' + Buffer.from(`${onec.username}:${onec.password}`).toString('base64') }
}

async function odataGet(pathAndQuery, timeoutMs = 5000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${TRADE_COP_BASE}${pathAndQuery}`, { headers: odataAuthHeader(), signal: controller.signal })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null // tunnel down, 1C unreachable, timeout, etc. — caller falls back gracefully
  } finally {
    clearTimeout(timer)
  }
}

// Resolves a phone number to a trade_cop Catalog_Контрагенты GUID. Same phone can legitimately
// match more than one contragent (real duplicate customer records happen in this business's
// 1C) — prefers whichever candidate actually owns a bonus card.
export async function resolveContragentByPhone(phone) {
  const digits = phone.replace(/\D/g, '').slice(-10)
  if (digits.length !== 10) return null
  const filter = encodeURIComponent(`Тип eq 'Телефон' and substringof('${digits}',Представление)`)
  const data = await odataGet(`InformationRegister_КонтактнаяИнформация?$format=json&$filter=${filter}`)
  if (!data) return null
  const candidates = [...new Set((data.value || []).filter((r) => r['Объект_Type'] === 'StandardODATA.Catalog_Контрагенты').map((r) => r['Объект']))]
  if (candidates.length === 0) return null
  for (const c of candidates) {
    if (await findBonusCard(c)) return c
  }
  return candidates[0]
}

// Catalog_ИнформационныеКарты holds card<->contragent assignment. ВладелецКарты is a
// polymorphic reference field — cast(Field,'TypeName') eq guid'...' is the working filter
// syntax (plain eq/substringof error out). Filters to Бонусная eq true since this catalog also
// holds plain discount-only cards.
export async function findBonusCard(contragentKey) {
  const filter = encodeURIComponent(`cast(ВладелецКарты,'Catalog_Контрагенты') eq guid'${contragentKey}' and Бонусная eq true`)
  const data = await odataGet(`Catalog_ИнформационныеКарты?$format=json&$filter=${filter}`)
  const row = data?.value?.[0]
  return row ? { cardNumber: row['КодКарты'], cardRefKey: row['Ref_Key'] } : null
}

// trade_cop's OData is a frozen snapshot stuck at ~2026-06-15 (confirmed via two independent
// document types both cutting off at the same date) — unfixable from our side, needs the 1C
// admin. So AccumulationRegister_БонусПокупателя/Balance() (still used for card lookup by
// contragent above — card *assignment* changes rarely, staleness there is low-risk) is NOT used
// for balance anymore. Balance comes from a custom HTTP-service the user built directly in `cr`
// (bypasses cr's missing-roles OData problem by running privileged, queries
// РегистрСведений.БонусПокупателя directly) — live, not frozen: confirmed it surfaces a
// same-day accrual trade_cop's OData couldn't see. See project-sportavto35-1c-odata-freeze and
// project-sportavto35-loyalty-cr memory for the full story.
const CR_BONUS_API = 'http://127.0.0.1:8016/cr/hs/apiBonus/v1'

function crApiDate(d) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

// YYYYMMDDHHmmss -> ISO string, or null if unparseable/blank.
function parseCrDate(s) {
  if (!s || s.length < 14) return null
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// The service already filters to currently-valid (non-expired, as of ?date=) bonus batches for
// the given card and returns each batch's current remaining amount directly (it's a
// "независимый" info register — each record IS the live remaining balance for that batch, not
// a movement to sum) — so the balance is just a sum of non-error rows, no client-side expiry
// logic. The per-batch rows themselves double as a lightweight accrual history (accrual date +
// expiry + remaining amount) — not a full transaction ledger (no spend events), but real data.
export async function getBonusDetails(cardNumber) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const date = crApiDate(new Date())
    const res = await fetch(`${CR_BONUS_API}/search/${encodeURIComponent(cardNumber)}?date=${date}`, { signal: controller.signal })
    if (!res.ok) return null
    const rows = await res.json()
    if (!Array.isArray(rows)) return null
    const batches = []
    let balance = 0
    for (const r of rows) {
      if (r['Ошибка']) continue
      const amount = r['Бонус'] || 0
      balance += amount
      batches.push({ accruedAt: parseCrDate(r['ДатаНачисления']), expiresAt: parseCrDate(r['СрокДействия']), amount })
    }
    batches.sort((a, b) => (b.accruedAt ?? '').localeCompare(a.accruedAt ?? ''))
    return { balance, batches }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
