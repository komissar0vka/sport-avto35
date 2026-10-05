import { Router } from 'express'
import { one, query } from './db.js'
import { newId } from './crypto.js'
import { logicalRole, permissionsOf } from './permissions.js'
import { hashWithPepper, randomToken, verifyPassword, hashPassword } from './crypto.js'

const SESSION_TTL_MS = 12 * 60 * 60 * 1000
const SESSION_COOKIE = 'sa_admin_session'

const ipHits = new Map()
function ipThrottled(ip) {
  const now = Date.now()
  const last = ipHits.get(ip) || 0
  if (now - last < 1000) return true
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

export async function getAdminFromRequest(req) {
  const token = req.cookies?.[SESSION_COOKIE]
  if (!token) return null
  const tokenHash = hashWithPepper(token)
  const session = await one('SELECT * FROM admin_sessions WHERE token_hash = $1', [tokenHash])
  if (!session || session.expires_at.getTime() < Date.now()) return null
  // A blocked user is logged out everywhere immediately, not at session expiry.
  return one('SELECT * FROM admin_users WHERE id = $1 AND is_active', [session.admin_id])
}

// method: 'password' | 'invite' | 'reset' — recorded with IP and device in admin_logins.
export async function createAdminSession(res, adminId, req, method = 'password') {
  const token = randomToken()
  await query(
    "INSERT INTO admin_sessions (token_hash, admin_id, created_at, expires_at) VALUES ($1, $2, now(), now() + $3 * interval '1 millisecond')",
    [hashWithPepper(token), adminId, SESSION_TTL_MS],
  )
  await query('UPDATE admin_users SET last_login_at = now() WHERE id = $1', [adminId])
  const ip = String(req?.headers?.['x-forwarded-for'] ?? req?.ip ?? '').split(',')[0].trim() || null
  await query('INSERT INTO admin_logins (id, admin_id, method, ip, user_agent) VALUES ($1,$2,$3,$4,$5)', [
    newId(),
    adminId,
    method,
    ip,
    String(req?.headers?.['user-agent'] ?? '').slice(0, 400) || null,
  ])
  setSessionCookie(res, token)
}

export async function requireAdmin(req, res, next) {
  const admin = await getAdminFromRequest(req)
  if (!admin) return res.status(401).json({ error: 'not_authenticated' })
  req.admin = admin
  next()
}

// Restrict a route to specific admin roles, e.g. requireRole('admin', 'sto_admin').
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.admin.role)) return res.status(403).json({ error: 'forbidden' })
    next()
  }
}

// True if this admin can act on the given shop: 'admin' and 'call_center' span every shop,
// 'sto_admin' and 'master' are pinned to the single shop_id on their account.
export function canAccessShop(admin, shopId) {
  if (admin.role === 'admin' || admin.role === 'call_center') return true
  return admin.shop_id === shopId
}

function toAdmin(admin) {
  return {
    id: admin.id,
    username: admin.username,
    fullName: admin.full_name ?? undefined,
    role: admin.role,
    shopId: admin.shop_id ?? undefined,
    isOwner: !!admin.is_owner,
    logicalRole: logicalRole(admin) ?? undefined,
    permissions: permissionsOf(admin),
  }
}

export const adminAuthRouter = Router()

adminAuthRouter.post('/login', async (req, res) => {
  const { username, password } = req.body || {}
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'invalid_request' })
  }
  if (ipThrottled(req.ip)) {
    return res.status(429).json({ error: 'too_many_requests' })
  }

  // Invited users log in with their e-mail; older accounts may still use a separate login name.
  const login = username.trim().toLowerCase()
  const admin = await one('SELECT * FROM admin_users WHERE username = $1 OR (email IS NOT NULL AND lower(email) = $1) ORDER BY (username = $1) DESC LIMIT 1', [login])
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'invalid_credentials' })
  }
  if (!admin.is_active) return res.status(403).json({ error: 'blocked' })
  // Masters are staffing-only records — they never get a panel session, even with a correct
  // password (which for masters is a generated placeholder they were never given anyway).
  // Correspondence with clients is handled by call_center/sto_admin/admin now.
  if (admin.role === 'master') {
    return res.status(403).json({ error: 'master_login_disabled' })
  }

  await createAdminSession(res, admin.id, req, 'password')
  res.json({ admin: toAdmin(admin) })
})

adminAuthRouter.get('/me', async (req, res) => {
  const admin = await getAdminFromRequest(req)
  if (!admin) return res.status(401).json({ error: 'not_authenticated' })
  res.json({ admin: toAdmin(admin) })
})

// Self-service profile update — distinct from employeesRouter's admin-managing-others PATCH.
// Changing the password requires the current one, since the admin is acting on their own account.
adminAuthRouter.patch('/me', async (req, res) => {
  const admin = await getAdminFromRequest(req)
  if (!admin) return res.status(401).json({ error: 'not_authenticated' })

  const b = req.body || {}
  const fullName = 'fullName' in b ? b.fullName : admin.full_name

  if (b.newPassword !== undefined) {
    if (typeof b.currentPassword !== 'string' || !verifyPassword(b.currentPassword, admin.password_hash)) {
      return res.status(400).json({ error: 'invalid_current_password' })
    }
    if (typeof b.newPassword !== 'string' || b.newPassword.length < 8) {
      return res.status(400).json({ error: 'weak_password' })
    }
    await query('UPDATE admin_users SET password_hash = $1 WHERE id = $2', [hashPassword(b.newPassword), admin.id])
  }

  await query('UPDATE admin_users SET full_name = $1 WHERE id = $2', [fullName ?? null, admin.id])
  const row = await one('SELECT * FROM admin_users WHERE id = $1', [admin.id])
  res.json({ admin: toAdmin(row) })
})

// Public: an employee following their emailed invite link, before they have a session.
adminAuthRouter.get('/invite/:token', async (req, res) => {
  const admin = await one('SELECT * FROM admin_users WHERE invite_token = $1', [req.params.token])
  if (!admin || !admin.invite_expires_at || admin.invite_expires_at.getTime() < Date.now()) {
    return res.status(404).json({ error: 'invalid_or_expired' })
  }
  const shop = admin.shop_id ? await one('SELECT name FROM shops WHERE id = $1', [admin.shop_id]) : null
  res.json({
    username: admin.username,
    fullName: admin.full_name ?? undefined,
    email: admin.email ?? undefined,
    role: admin.role,
    shopName: shop?.name ?? undefined,
    // An already-activated account following the link = password reset, not a first invite.
    kind: admin.activated_at ? 'reset' : 'invite',
  })
})

adminAuthRouter.post('/invite/:token/accept', async (req, res) => {
  const admin = await one('SELECT * FROM admin_users WHERE invite_token = $1', [req.params.token])
  if (!admin || !admin.invite_expires_at || admin.invite_expires_at.getTime() < Date.now()) {
    return res.status(404).json({ error: 'invalid_or_expired' })
  }
  if (admin.role === 'master') return res.status(400).json({ error: 'master_no_login' })
  const { password } = req.body || {}
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'weak_password' })
  }
  if (!admin.is_active) return res.status(403).json({ error: 'blocked' })
  await query(
    'UPDATE admin_users SET password_hash = $1, invite_token = NULL, invite_expires_at = NULL, activated_at = COALESCE(activated_at, now()) WHERE id = $2',
    [hashPassword(password), admin.id],
  )
  // Straight into the system after creating the password — no second login step.
  await createAdminSession(res, admin.id, req, admin.activated_at ? 'reset' : 'invite')
  const row = await one('SELECT * FROM admin_users WHERE id = $1', [admin.id])
  res.json({ ok: true, admin: toAdmin(row) })
})

// Re-confirm the signed-in admin's own password (e.g. to leave «Режим мастера» on a shared
// shop-floor computer). Throttled like login.
adminAuthRouter.post('/verify-password', async (req, res) => {
  const admin = await getAdminFromRequest(req)
  if (!admin) return res.status(401).json({ error: 'not_authenticated' })
  if (ipThrottled(req.ip)) return res.status(429).json({ error: 'too_many_requests' })
  const ok = typeof req.body?.password === 'string' && verifyPassword(req.body.password, admin.password_hash)
  res.status(ok ? 200 : 401).json({ ok })
})

adminAuthRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE]
  if (token) {
    await query('DELETE FROM admin_sessions WHERE token_hash = $1', [hashWithPepper(token)])
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' })
  res.json({ ok: true })
})
