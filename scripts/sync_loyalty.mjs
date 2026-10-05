// Periodic full refresh of physical in-store loyalty card (card number + points balance) for
// every site user already linked to a 1C contragent, plus phone-based resolution for anyone not
// linked yet. Runs on cron (*/20 * * * *) as a safety net / batch refresh — the live path (a
// customer just opening their bonus page) is handled inline by
// server/src/account.js's GET /api/account/loyalty-card using the same helpers, so this script
// mostly matters for freshness when nobody's actively looking, and for onboarding phone links.
//
// Depends on onec-tunnel.service (a persistent SSH port-forward into the office LAN) already
// being up on 127.0.0.1:8016 — this script does NOT spawn/kill its own tunnel, unlike the
// original version. See project-sportavto35-loyalty-cr memory for the full history: an earlier
// version scraped a separate 1C base via Playwright, then switched to trade_cop's own
// AccumulationRegister_БонусПокупателя (clean OData, no browser) — but trade_cop's OData turned
// out to be a frozen ~2-month-stale snapshot (see project-sportavto35-1c-odata-freeze), so
// balance now comes from a custom HTTP-service the user built in `cr` instead (live, not
// frozen); card lookup by contragent still goes through trade_cop (low staleness risk there).
//
// READ-ONLY against 1C — only ever GET.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'
import { resolveContragentByPhone, findBonusCard, getBonusDetails } from '../server/src/oneCLoyalty.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

async function checkTunnel() {
  try {
    await fetch('http://127.0.0.1:8016/trade_cop/odata/standard.odata/')
    return true
  } catch {
    return false
  }
}

async function resolveContragentKeys() {
  const { rows: users } = await pool.query(
    `SELECT id, phone FROM users WHERE phone IS NOT NULL AND phone <> '' AND onec_contragent_key IS NULL`,
  )
  let resolved = 0
  for (const u of users) {
    const contragentKey = await resolveContragentByPhone(u.phone)
    if (!contragentKey) continue
    await pool.query('UPDATE users SET onec_contragent_key = $1 WHERE id = $2', [contragentKey, u.id])
    resolved++
  }
  return { checked: users.length, resolved }
}

async function main() {
  if (!(await checkTunnel())) {
    console.error('onec-tunnel.service does not appear to be up (127.0.0.1:8016 unreachable) — aborting.')
    process.exit(1)
  }

  console.log('Resolving site users -> 1C contragent by phone...')
  const { checked, resolved } = await resolveContragentKeys()
  console.log(`Checked ${checked} users without a linked contragent, resolved ${resolved}`)

  const { rows: linkedUsers } = await pool.query(`SELECT DISTINCT onec_contragent_key FROM users WHERE onec_contragent_key IS NOT NULL`)
  console.log(`Refreshing card/balance for ${linkedUsers.length} linked contragents...`)

  let updated = 0
  for (const { onec_contragent_key: contragentKey } of linkedUsers) {
    const card = await findBonusCard(contragentKey)
    if (!card) continue // linked but no bonus-type card, nothing to show
    const details = await getBonusDetails(card.cardNumber)
    if (details === null) continue
    const balance = details.balance
    await pool.query(
      `INSERT INTO loyalty_cards (contragent_key, card_number, balance, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (contragent_key) DO UPDATE SET card_number = $2, balance = $3, updated_at = now()`,
      [contragentKey, card.cardNumber, balance],
    )
    updated++
  }
  console.log(`Updated ${updated} loyalty_cards rows.`)
  console.log('Done.')
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
