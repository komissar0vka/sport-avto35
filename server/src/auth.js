import { Router } from 'express'
import { one, query } from './db.js'
import { sendOtpEmail } from './mailer.js'
import { hashWithPepper, randomToken, generateOtpCode, newId } from './crypto.js'
import { normalizeRuPhone } from './phone.js'

const CODE_TTL_MS = 10 * 60 * 1000
const RESEND_COOLDOWN_MS = 45 * 1000
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000
const MAX_ATTEMPTS = 5
const SESSION_COOKIE = 'sa_session'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// very small in-memory throttle, in addition to the per-email DB cooldown,
// to slow down bursts from a single IP across many email addresses
const ipHits = new Map()
function ipThrottled(ip) {
  const now = Date.now()
  const last = ipHits.get(ip) || 0
  if (now - last < 3000) return true
  ipHits.set(ip, now)
  return false
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: SESSION_TTL_MS,
    path: '/',
  })
}

function toPublicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    phone: u.phone,
    referralSource: u.referral_source,
    onboarded: u.onboarded_at != null,
    bonusBalance: u.bonus_balance,
    marketingConsent: u.marketing_consent,
    manualCardNumber: u.manual_card_number,
  }
}

export async function getUserFromRequest(req) {
  const token = req.cookies?.[SESSION_COOKIE]
  if (!token) return null
  const tokenHash = hashWithPepper(token)
  const session = await one('SELECT * FROM sessions WHERE token_hash = $1', [tokenHash])
  if (!session || session.expires_at.getTime() < Date.now()) return null
  return one('SELECT * FROM users WHERE id = $1', [session.user_id])
}

export async function requireAuth(req, res, next) {
  const user = await getUserFromRequest(req)
  if (!user) return res.status(401).json({ error: 'not_authenticated' })
  req.user = user
  next()
}

export const authRouter = Router()

authRouter.post('/request-code', async (req, res) => {
  const { email, consent } = req.body || {}
  if (typeof email !== 'string' || !EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'invalid_email' })
  }
  if (consent !== true) {
    return res.status(400).json({ error: 'consent_required' })
  }
  if (ipThrottled(req.ip)) {
    return res.status(429).json({ error: 'too_many_requests' })
  }

  const normalizedEmail = email.trim().toLowerCase()
  const existing = await one('SELECT * FROM otp_codes WHERE email = $1', [normalizedEmail])
  if (existing && Date.now() - existing.last_sent_at.getTime() < RESEND_COOLDOWN_MS) {
    return res.status(429).json({
      error: 'resend_cooldown',
      retryAfterMs: RESEND_COOLDOWN_MS - (Date.now() - existing.last_sent_at.getTime()),
    })
  }

  const code = generateOtpCode()
  const codeHash = hashWithPepper(code)
  const now = Date.now()

  await query(
    `INSERT INTO otp_codes (email, code_hash, expires_at, attempts, last_sent_at)
     VALUES ($1, $2, to_timestamp($3 / 1000.0), 0, to_timestamp($4 / 1000.0))
     ON CONFLICT (email) DO UPDATE SET code_hash = $2, expires_at = to_timestamp($3 / 1000.0), attempts = 0, last_sent_at = to_timestamp($4 / 1000.0)`,
    [normalizedEmail, codeHash, now + CODE_TTL_MS, now],
  )

  try {
    await sendOtpEmail(normalizedEmail, code)
  } catch (err) {
    console.error('sendOtpEmail failed', err)
    return res.status(502).json({ error: 'email_send_failed' })
  }

  res.json({ ok: true })
})

authRouter.post('/verify-code', async (req, res) => {
  const { email, code } = req.body || {}
  if (typeof email !== 'string' || typeof code !== 'string') {
    return res.status(400).json({ error: 'invalid_request' })
  }
  const normalizedEmail = email.trim().toLowerCase()
  const row = await one('SELECT * FROM otp_codes WHERE email = $1', [normalizedEmail])

  if (!row || row.expires_at.getTime() < Date.now()) {
    return res.status(400).json({ error: 'code_expired' })
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    await query('DELETE FROM otp_codes WHERE email = $1', [normalizedEmail])
    return res.status(400).json({ error: 'too_many_attempts' })
  }

  const codeHash = hashWithPepper(code.trim())
  if (codeHash !== row.code_hash) {
    await query('UPDATE otp_codes SET attempts = attempts + 1 WHERE email = $1', [normalizedEmail])
    return res.status(400).json({ error: 'invalid_code' })
  }

  await query('DELETE FROM otp_codes WHERE email = $1', [normalizedEmail])

  let user = await one('SELECT * FROM users WHERE email = $1', [normalizedEmail])
  if (!user) {
    const id = newId()
    await query(
      'INSERT INTO users (id, email, name, phone, bonus_balance, created_at, consent_at) VALUES ($1, $2, NULL, NULL, 0, now(), now())',
      [id, normalizedEmail],
    )
    user = await one('SELECT * FROM users WHERE id = $1', [id])
  }

  const token = randomToken()
  const tokenHash = hashWithPepper(token)
  await query(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ($1, $2, now(), now() + $3 * interval \'1 millisecond\')',
    [tokenHash, user.id, SESSION_TTL_MS],
  )

  setSessionCookie(res, token)
  res.json({ user: toPublicUser(user) })
})

authRouter.get('/me', async (req, res) => {
  const user = await getUserFromRequest(req)
  if (!user) return res.status(401).json({ error: 'not_authenticated' })
  res.json({ user: toPublicUser(user) })
})

authRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE]
  if (token) {
    await query('DELETE FROM sessions WHERE token_hash = $1', [hashWithPepper(token)])
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' })
  res.json({ ok: true })
})

authRouter.patch('/profile', requireAuth, async (req, res) => {
  const { name, phone, referralSource, completeOnboarding, marketingConsent, manualCardNumber } = req.body || {}
  const nextName = typeof name === 'string' ? name.slice(0, 120) : req.user.name
  let nextPhone = req.user.phone
  if (typeof phone === 'string') {
    const trimmed = phone.trim()
    if (trimmed === '') {
      nextPhone = null
    } else {
      const normalized = normalizeRuPhone(trimmed)
      if (!normalized) return res.status(400).json({ error: 'invalid_phone' })
      nextPhone = normalized
    }
  }
  const nextReferral = typeof referralSource === 'string' ? referralSource.slice(0, 120) : req.user.referral_source
  const nextMarketingConsent = typeof marketingConsent === 'boolean' ? marketingConsent : req.user.marketing_consent
  const nextManualCardNumber =
    typeof manualCardNumber === 'string' ? manualCardNumber.trim().slice(0, 40) || null : req.user.manual_card_number
  // Phone changed -> the cached 1C contragent link (resolved by phone) is stale, drop it so the
  // next loyalty sync re-resolves it instead of pointing at the wrong person's card/balance.
  const phoneChanged = nextPhone !== req.user.phone

  await query(
    `UPDATE users SET name = $1, phone = $2, referral_source = $3, marketing_consent = $4, manual_card_number = $5,
     onboarded_at = COALESCE(onboarded_at, CASE WHEN $6 THEN now() ELSE NULL END),
     onec_contragent_key = CASE WHEN $7 THEN NULL ELSE onec_contragent_key END
     WHERE id = $8`,
    [nextName, nextPhone, nextReferral, nextMarketingConsent, nextManualCardNumber, completeOnboarding === true, phoneChanged, req.user.id],
  )

  const user = await one('SELECT * FROM users WHERE id = $1', [req.user.id])
  res.json({ user: toPublicUser(user) })
})
