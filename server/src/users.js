import { Router } from 'express'
import { one, many, query } from './db.js'
import { newId, hashPassword, randomToken } from './crypto.js'
import { requireAdmin } from './adminAuth.js'
import { sendUserInviteEmail, sendPasswordResetEmail } from './mailer.js'
import { logAudit } from './audit.js'
import { PERMISSIONS, ROLE_DEFAULTS, ROLE_TITLES, logicalRole, permissionsOf, requirePermission } from './permissions.js'

// System USERS (people who log in): invited by e-mail, set their own password, can be blocked.
// Masters are not users — they're managed in employees.js and never log in. Mounted at
// /api/admin/users.
export const usersRouter = Router()
usersRouter.use(requireAdmin)

const INVITE_TTL_H = 24
const APP_URL = 'https://sto.komissarovka.ru'
const USER_ROLES = ['admin', 'sto_admin', 'call_center', 'manager']
export const ROLE_LABELS = {
  owner: 'Главный администратор',
  admin: 'Руководитель',
  sto_admin: 'Администратор СТО',
  call_center: 'Колл-центр',
  manager: 'Менеджер',
}
const roleLabel = (u) => ROLE_TITLES[logicalRole(u)] ?? ROLE_LABELS[u.role] ?? u.role
ROLE_LABELS.manager = ROLE_TITLES.MANAGER_SELECTION

// Who may invite which roles:
//   owner (Главный администратор) → Руководитель, Администратор СТО, Колл-центр, Менеджер
//   admin (Руководитель)         → Администратор СТО, Колл-центр, Менеджер
//   sto_admin                    → Администратор СТО of their own branch only
//   call_center / manager        → nobody
function invitableRoles(actor) {
  if (actor.role === 'admin' && actor.is_owner) return ['admin', 'sto_admin', 'call_center', 'manager']
  if (actor.role === 'admin') return ['sto_admin', 'call_center', 'manager']
  if (actor.role === 'sto_admin') return ['sto_admin']
  return []
}

// Whether `actor` may manage (resend/reset/block/edit) an existing user.
function canManage(actor, target) {
  if (target.role === 'master') return false
  if (target.is_owner) return false // nobody manages the owner through this screen
  if (actor.role === 'admin' && actor.is_owner) return true
  if (actor.role === 'admin') return target.role !== 'admin'
  if (actor.role === 'sto_admin') return target.role === 'sto_admin' && target.shop_id === actor.shop_id
  return false
}

function statusOf(u) {
  if (!u.is_active) return 'blocked'
  if (u.activated_at) return 'active'
  if (u.invite_revoked_at) return 'revoked'
  if (u.invite_expires_at && new Date(u.invite_expires_at).getTime() > Date.now()) return 'invited'
  return 'expired'
}

function toUser(u, actor) {
  return {
    id: u.id,
    fullName: u.full_name ?? u.username,
    email: u.email ?? undefined,
    phone: u.phone ?? undefined,
    role: u.role,
    isOwner: !!u.is_owner,
    roleLabel: roleLabel(u),
    shopId: u.shop_id ?? undefined,
    shopName: u.shop_name ?? undefined,
    status: statusOf(u),
    lastLoginAt: u.last_login_at ?? undefined,
    invitedAt: u.invite_expires_at && !u.activated_at ? new Date(new Date(u.invite_expires_at).getTime() - INVITE_TTL_H * 3600000) : undefined,
    invitedBy: u.invited_by_name ?? undefined,
    createdAt: u.created_at,
    canManage: canManage(actor, u) && u.id !== actor.id,
    logicalRole: logicalRole(u),
    permissions: permissionsOf(u),
    permissionsOverride: u.permissions_override ?? {},
  }
}

const SELECT_USERS = `
  SELECT u.*, s.name AS shop_name, ib.full_name AS invited_by_name
  FROM admin_users u
  LEFT JOIN shops s ON s.id = u.shop_id
  LEFT JOIN admin_users ib ON ib.id = u.invited_by
  WHERE u.role <> 'master'`

async function issueToken(userId) {
  const token = randomToken()
  await query(`UPDATE admin_users SET invite_token = $1, invite_expires_at = now() + interval '${INVITE_TTL_H} hours' WHERE id = $2`, [token, userId])
  return token
}

async function sendInvite(user, actor) {
  const token = await issueToken(user.id)
  await query('UPDATE admin_users SET invite_revoked_at = NULL WHERE id = $1', [user.id])
  const inviteUrl = `${APP_URL}/invite/${token}`
  const shop = user.shop_id ? await one('SELECT name FROM shops WHERE id = $1', [user.shop_id]) : null
  // Test/demo addresses (*.local) can't receive mail.
  if (user.email.endsWith('.local')) return { emailSent: false }
  try {
    await sendUserInviteEmail(user.email, {
      fullName: user.full_name,
      roleLabel: roleLabel(user),
      shopName: shop?.name ?? (user.role === 'sto_admin' ? undefined : 'все филиалы'),
      inviteUrl,
      inviterName: actor.full_name || actor.username,
    })
    return { emailSent: true }
  } catch (err) {
    console.error('invite email failed:', err.message)
    return { emailSent: false }
  }
}

usersRouter.get('/', requirePermission('users.view'), async (req, res) => {
  const a = req.admin
  const rows =
    a.role === 'sto_admin'
      ? await many(`${SELECT_USERS} AND (u.shop_id = $1 OR u.id = $2) ORDER BY u.is_owner DESC, u.role, u.full_name`, [a.shop_id, a.id])
      : await many(`${SELECT_USERS} ORDER BY u.is_owner DESC, u.role, u.full_name`)
  res.json({
    users: rows.map((u) => toUser(u, a)),
    invitableRoles: invitableRoles(a),
    roleLabels: ROLE_LABELS,
    permissionsCatalog: PERMISSIONS,
    roleDefaults: ROLE_DEFAULTS,
  })
})

usersRouter.post('/invite', requirePermission('users.invite'), async (req, res) => {
  const a = req.admin
  const b = req.body || {}
  const role = String(b.role || '')
  if (!invitableRoles(a).includes(role)) return res.status(403).json({ error: 'role_not_allowed' })
  const email = String(b.email || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'invalid_email' })
  const fullName = [b.firstName, b.lastName].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ')
  if (!fullName) return res.status(400).json({ error: 'invalid_name' })
  let shopId = role === 'sto_admin' ? String(b.shopId || '') : null
  if (a.role === 'sto_admin') shopId = a.shop_id
  if (role === 'sto_admin' && !(await one('SELECT id FROM shops WHERE id = $1', [shopId]))) return res.status(400).json({ error: 'shop_required' })

  const taken = await one('SELECT id FROM admin_users WHERE username = $1 OR lower(email) = $1', [email])
  if (taken) return res.status(409).json({ error: 'email_taken' })

  const id = newId()
  // No usable password until the invitee sets one themselves.
  await query(
    `INSERT INTO admin_users (id, username, password_hash, full_name, email, phone, role, shop_id, invited_by, activated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL)`,
    [id, email, hashPassword(randomToken()), fullName, email, String(b.phone || '').trim() || null, role, shopId, a.id],
  )
  const user = await one('SELECT * FROM admin_users WHERE id = $1', [id])
  const sent = await sendInvite(user, a)
  await logAudit(a, { shopId, entity: 'user', entityId: id, message: `Приглашён пользователь ${fullName} (${email}) — ${roleLabel(user)}` })
  const row = await one(`${SELECT_USERS} AND u.id = $1`, [id])
  res.status(201).json({ user: toUser(row, a), ...sent })
})

async function loadManageable(req, res) {
  const target = await one(`${SELECT_USERS} AND u.id = $1`, [req.params.id])
  if (!target) {
    res.status(404).json({ error: 'not_found' })
    return null
  }
  if (!canManage(req.admin, target) || target.id === req.admin.id) {
    res.status(403).json({ error: 'forbidden' })
    return null
  }
  return target
}

usersRouter.post('/:id/resend', requirePermission('users.invite'), async (req, res) => {
  const target = await loadManageable(req, res)
  if (!target) return
  if (target.activated_at) return res.status(400).json({ error: 'already_active' })
  if (!target.email) return res.status(400).json({ error: 'no_email' })
  const sent = await sendInvite(target, req.admin)
  await logAudit(req.admin, { shopId: target.shop_id, entity: 'user', entityId: target.id, message: `Приглашение отправлено повторно (старая ссылка больше не действует): ${target.full_name}` })
  res.json({ ok: true, ...sent })
})

usersRouter.post('/:id/reset-password', requirePermission('users.invite'), async (req, res) => {
  const target = await loadManageable(req, res)
  if (!target) return
  if (!target.activated_at) return res.status(400).json({ error: 'not_active_yet' })
  if (!target.email) return res.status(400).json({ error: 'no_email' })
  const token = await issueToken(target.id)
  try {
    await sendPasswordResetEmail(target.email, { fullName: target.full_name, resetUrl: `${APP_URL}/invite/${token}` })
  } catch (err) {
    console.error('reset email failed:', err.message)
    return res.status(502).json({ error: 'email_failed' })
  }
  await logAudit(req.admin, { shopId: target.shop_id, entity: 'user', entityId: target.id, message: `Отправлено письмо для сброса пароля: ${target.full_name}` })
  res.json({ ok: true })
})

usersRouter.patch('/:id', requirePermission('users.invite'), async (req, res) => {
  const target = await loadManageable(req, res)
  if (!target) return
  const a = req.admin
  const b = req.body || {}
  const changes = []
  let role = target.role
  let shopId = target.shop_id
  if (b.role !== undefined && b.role !== target.role) {
    if (!USER_ROLES.includes(b.role) || !invitableRoles(a).includes(b.role)) return res.status(403).json({ error: 'role_not_allowed' })
    role = b.role
    changes.push(`роль ${roleLabel(target)} → ${roleLabel({ ...target, role })}`)
  }
  // Branch changes: never by a sto_admin (they manage only their own branch's people).
  if (b.shopId !== undefined && a.role !== 'sto_admin') {
    shopId = b.shopId || null
    if (shopId && !(await one('SELECT id FROM shops WHERE id = $1', [shopId]))) return res.status(400).json({ error: 'invalid_shop' })
  }
  if (role === 'sto_admin' && !shopId) return res.status(400).json({ error: 'shop_required' })
  if (role !== 'sto_admin') shopId = null
  if (shopId !== target.shop_id) {
    const names = await many('SELECT id, name FROM shops WHERE id = ANY($1::text[])', [[shopId, target.shop_id].filter(Boolean)])
    const n = (id) => names.find((x) => x.id === id)?.name.replace('Спорт-авто на ', '') ?? 'все филиалы'
    changes.push(`филиал ${n(target.shop_id)} → ${n(shopId)}`)
  }
  const isActive = typeof b.isActive === 'boolean' ? b.isActive : target.is_active
  if (isActive !== target.is_active) changes.push(isActive ? 'доступ восстановлен' : 'заблокирован')
  const fullName = typeof b.fullName === 'string' && b.fullName.trim() ? b.fullName.trim() : target.full_name
  if (fullName !== target.full_name) changes.push(`имя «${fullName}»`)
  const phone = typeof b.phone === 'string' ? b.phone.trim() || null : target.phone
  if (phone !== target.phone) changes.push(`телефон ${phone ?? '—'}`)

  await query('UPDATE admin_users SET role = $1, shop_id = $2, is_active = $3, full_name = $4, phone = $5 WHERE id = $6', [role, shopId, isActive, fullName, phone, target.id])
  // Blocking signs the user out everywhere right away.
  if (!isActive) await query('DELETE FROM admin_sessions WHERE admin_id = $1', [target.id])
  if (changes.length) await logAudit(a, { shopId: shopId ?? target.shop_id, entity: 'user', entityId: target.id, message: `${target.full_name}: ${changes.join(', ')}` })
  const row = await one(`${SELECT_USERS} AND u.id = $1`, [target.id])
  res.json({ user: toUser(row, a) })
})

// The current invitation link, on demand («Скопировать ссылку приглашения») — never listed.
usersRouter.get('/:id/invite-link', requirePermission('users.invite'), async (req, res) => {
  const target = await loadManageable(req, res)
  if (!target) return
  if (statusOf(target) !== 'invited') return res.status(400).json({ error: 'no_active_invite' })
  const row = await one('SELECT invite_token FROM admin_users WHERE id = $1', [target.id])
  await logAudit(req.admin, { shopId: target.shop_id, entity: 'user', entityId: target.id, message: `Скопирована ссылка приглашения: ${target.full_name}` })
  res.json({ inviteUrl: `${APP_URL}/invite/${row.invite_token}`, expiresAt: target.invite_expires_at })
})

// Withdraw an invitation: the link dies immediately; the row stays (no physical deletion).
usersRouter.post('/:id/revoke', requirePermission('users.invite'), async (req, res) => {
  const target = await loadManageable(req, res)
  if (!target) return
  if (target.activated_at) return res.status(400).json({ error: 'already_active' })
  await query('UPDATE admin_users SET invite_token = NULL, invite_expires_at = NULL, invite_revoked_at = now() WHERE id = $1', [target.id])
  await logAudit(req.admin, { shopId: target.shop_id, entity: 'user', entityId: target.id, message: `Приглашение отозвано: ${target.full_name} (${target.email})` })
  const row = await one(`${SELECT_USERS} AND u.id = $1`, [target.id])
  res.json({ user: toUser(row, req.admin) })
})

// Sign-in history (time, method, IP, device) — for admins who manage this user, or yourself.
usersRouter.get('/:id/logins', async (req, res) => {
  const target = await one(`${SELECT_USERS} AND u.id = $1`, [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  const self = target.id === req.admin.id
  if (!self && !(permissionsOf(req.admin).includes('users.invite') && canManage(req.admin, target))) {
    return res.status(403).json({ error: 'forbidden' })
  }
  const rows = await many('SELECT created_at, method, ip, user_agent FROM admin_logins WHERE admin_id = $1 ORDER BY created_at DESC LIMIT 20', [target.id])
  res.json(rows.map((r) => ({ at: r.created_at, method: r.method, ip: r.ip ?? undefined, userAgent: r.user_agent ?? undefined })))
})

// Per-user permission adjustments on top of the role (owner only).
usersRouter.put('/:id/permissions', requirePermission('users.permissions'), async (req, res) => {
  const target = await loadManageable(req, res)
  if (!target) return
  const clean = (list) => (Array.isArray(list) ? [...new Set(list.filter((p) => PERMISSIONS[p]))] : [])
  const override = { grant: clean(req.body?.grant), revoke: clean(req.body?.revoke) }
  await query('UPDATE admin_users SET permissions_override = $1 WHERE id = $2', [JSON.stringify(override), target.id])
  const t = (p) => PERMISSIONS[p]
  const parts = [override.grant.length && `добавлено: ${override.grant.map(t).join(', ')}`, override.revoke.length && `запрещено: ${override.revoke.map(t).join(', ')}`].filter(Boolean)
  await logAudit(req.admin, { shopId: target.shop_id, entity: 'user', entityId: target.id, message: `${target.full_name}: права ${parts.length ? parts.join('; ') : 'по роли'}` })
  const row = await one(`${SELECT_USERS} AND u.id = $1`, [target.id])
  res.json({ user: toUser(row, req.admin) })
})
