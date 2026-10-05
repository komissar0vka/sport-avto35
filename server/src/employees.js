import { Router } from 'express'
import { one, many, query } from './db.js'
import { newId, hashPassword, randomToken } from './crypto.js'
import { requireAdmin, requireRole } from './adminAuth.js'
import { sendEmployeeInviteEmail } from './mailer.js'
import { MASTER_IN_SHOP_SQL } from './scheduling.js'
import { logAudit } from './audit.js'
import { requirePermission } from './permissions.js'

export const employeesRouter = Router()
employeesRouter.use(requireAdmin)

const ROLES = ['admin', 'call_center', 'sto_admin', 'master', 'manager']
const INVITE_TTL_MS = 3 * 24 * 60 * 60 * 1000

function toEmployee(e) {
  return {
    id: e.id,
    username: e.username,
    fullName: e.full_name ?? undefined,
    email: e.email ?? undefined,
    phone: e.phone ?? undefined,
    role: e.role,
    position: e.position ?? undefined,
    normHoursMonth: e.norm_hours_month ?? 0,
    shopId: e.shop_id ?? undefined,
    shopName: e.shop_name ?? undefined,
    // Home shop first, then any extra branches from master_shops.
    shopIds: [...new Set([e.shop_id, ...(e.extra_shop_ids ?? [])].filter(Boolean))],
    displayOrder: e.display_order,
    onlineBookingEnabled: e.online_booking_enabled,
    servicesCount: e.services_count !== undefined ? Number(e.services_count) : undefined,
    hasPendingInvite: !!e.invite_token,
    // Master: shown in calendars/booking. User: may log in (false = blocked).
    isActive: e.is_active,
    isOwner: !!e.is_owner,
    createdAt: e.created_at,
  }
}

const SELECT_EMPLOYEE = `
  SELECT e.*, s.name AS shop_name,
    (SELECT count(*) FROM master_services ms WHERE ms.master_id = e.id) AS services_count,
    (SELECT array_agg(mx.shop_id) FROM master_shops mx WHERE mx.master_id = e.id) AS extra_shop_ids
  FROM admin_users e LEFT JOIN shops s ON s.id = e.shop_id
`

// sto_admin only ever manages 'master' accounts pinned to their own shop.
function scopeForRequest(req, body) {
  if (req.admin.role === 'sto_admin') return { role: 'master', shopId: req.admin.shop_id }
  return { role: body.role, shopId: body.shopId ?? null }
}

// Read-only for any staff role (the booking calendar needs master names/columns for
// call_center and master too); mutating routes below stay restricted to admin/sto_admin.
employeesRouter.get('/', async (req, res) => {
  const rows =
    req.admin.role === 'sto_admin' || req.admin.role === 'master'
      ? await many(`${SELECT_EMPLOYEE} WHERE e.role = 'master' AND ${MASTER_IN_SHOP_SQL} ORDER BY e.display_order, e.created_at`, [req.admin.shop_id])
      : await many(`${SELECT_EMPLOYEE} ORDER BY e.display_order, e.created_at`)
  res.json(rows.map(toEmployee))
})

// Persist a new manual display order — body: { ids: [id, id, ...] } in the desired order.
// admin sees/reorders everyone; sto_admin may only reorder masters pinned to their own shop.
employeesRouter.patch('/reorder', requireRole('admin', 'sto_admin'), async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : []
  if (ids.length === 0) return res.status(400).json({ error: 'invalid_request' })
  if (req.admin.role === 'sto_admin') {
    const owned = await many("SELECT id FROM admin_users WHERE role = 'master' AND shop_id = $1", [req.admin.shop_id])
    const ownedIds = new Set(owned.map((r) => r.id))
    if (!ids.every((id) => ownedIds.has(id))) return res.status(403).json({ error: 'forbidden' })
  }
  for (let i = 0; i < ids.length; i++) {
    await query('UPDATE admin_users SET display_order = $1 WHERE id = $2', [i, ids[i]])
  }
  res.json({ ok: true })
})

employeesRouter.use(requireRole('admin', 'sto_admin'), requirePermission('employees.edit'))

employeesRouter.post('/', async (req, res) => {
  const b = req.body || {}
  const { role, shopId } = scopeForRequest(req, b)
  // System users are only ever created by e-mail invitation (users.js) — nobody sets a password
  // for someone else. This endpoint now creates masters only.
  if (role !== 'master') return res.status(410).json({ error: 'use_invite' })
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'invalid_role' })
  if (role !== 'admin' && role !== 'call_center' && !shopId) {
    return res.status(400).json({ error: 'shop_required' })
  }

  // Masters are staffing-only records now — no login, so the admin creating one never types a
  // username/password. A placeholder is generated to satisfy admin_users' NOT NULL columns but
  // is never usable: adminAuth.js's login handler rejects role='master' outright regardless of
  // credentials, and the invite-a-password flow below also refuses master targets.
  let username
  let passwordHash
  if (role === 'master') {
    username = `master_${randomToken(6)}`
    passwordHash = hashPassword(randomToken())
  } else {
    if (typeof b.username !== 'string' || typeof b.password !== 'string' || b.password.length < 8) {
      return res.status(400).json({ error: 'invalid_request' })
    }
    username = b.username.trim().toLowerCase()
    passwordHash = hashPassword(b.password)
  }

  const existing = await one('SELECT id FROM admin_users WHERE username = $1', [username])
  if (existing) return res.status(409).json({ error: 'username_taken' })

  const id = newId()
  const orderRow = await one('SELECT COALESCE(max(display_order), 0) + 1 AS next FROM admin_users')
  await query(
    `INSERT INTO admin_users (id, username, password_hash, full_name, email, role, shop_id, position, display_order, phone, online_booking_enabled, is_active, activated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $6 = 'master' THEN NULL ELSE now() END)`,
    [
      id,
      username,
      passwordHash,
      b.fullName ?? null,
      b.email ?? null,
      role,
      shopId ?? null,
      b.position ?? null,
      orderRow.next,
      b.phone ? String(b.phone).trim() : null,
      b.onlineBookingEnabled !== false,
      b.isActive !== false,
    ],
  )
  await logAudit(req.admin, { shopId, entity: 'employee', entityId: id, message: `Добавлен ${role === 'master' ? 'мастер' : 'сотрудник'} ${b.fullName ?? username}` })
  const row = await one(`${SELECT_EMPLOYEE} WHERE e.id = $1`, [id])
  res.status(201).json(toEmployee(row))
})

employeesRouter.patch('/:id', async (req, res) => {
  const target = await one('SELECT * FROM admin_users WHERE id = $1', [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  if (req.admin.role === 'sto_admin' && (target.role !== 'master' || target.shop_id !== req.admin.shop_id)) {
    return res.status(403).json({ error: 'forbidden' })
  }

  const b = req.body || {}
  const fullName = 'fullName' in b ? b.fullName : target.full_name
  const email = 'email' in b ? b.email : target.email
  const phone = 'phone' in b ? b.phone : target.phone
  const position = 'position' in b ? b.position : target.position
  const normHoursMonth = 'normHoursMonth' in b ? Number(b.normHoursMonth) || 0 : target.norm_hours_month
  const onlineBookingEnabled = 'onlineBookingEnabled' in b ? Boolean(b.onlineBookingEnabled) : target.online_booking_enabled
  // Only masters are (de)activated here; blocking system users goes through users.js.
  const isActive = 'isActive' in b && target.role === 'master' ? Boolean(b.isActive) : target.is_active
  let role = target.role
  let shopId = target.shop_id
  if (req.admin.role === 'admin') {
    if (b.role && ROLES.includes(b.role)) role = b.role
    if ('shopId' in b) shopId = b.shopId ?? null
  }
  await query(
    'UPDATE admin_users SET full_name = $1, email = $2, phone = $3, role = $4, shop_id = $5, position = $6, online_booking_enabled = $7, norm_hours_month = $8, is_active = $9 WHERE id = $10',
    [fullName ?? null, email ?? null, phone ?? null, role, shopId, position ?? null, onlineBookingEnabled, normHoursMonth, isActive, req.params.id],
  )
  // Passwords are never set by another person any more — users reset their own by e-mail
  // («Сбросить пароль» in «Пользователи системы»). A password in the body is ignored.
  const changes = [
    (fullName ?? null) !== (target.full_name ?? null) && `имя «${fullName}»`,
    (position ?? null) !== (target.position ?? null) && `должность «${position ?? ''}»`,
    (phone ?? null) !== (target.phone ?? null) && `телефон ${phone ?? '—'}`,
    onlineBookingEnabled !== target.online_booking_enabled && `онлайн-запись ${onlineBookingEnabled ? 'включена' : 'выключена'}`,
    normHoursMonth !== target.norm_hours_month && `норма ${normHoursMonth} ч/мес`,
    role !== target.role && `роль ${role}`,
    shopId !== target.shop_id && `основной филиал ${shopId ?? '—'}`,
    isActive !== target.is_active && (isActive ? 'снова активен' : 'неактивен'),
  ].filter(Boolean)
  if (changes.length) {
    await logAudit(req.admin, { shopId: target.shop_id, entity: 'employee', entityId: target.id, message: `${target.full_name || target.username}: ${changes.join(', ')}` })
  }
  const row = await one(`${SELECT_EMPLOYEE} WHERE e.id = $1`, [req.params.id])
  res.json(toEmployee(row))
})

employeesRouter.delete('/:id', async (req, res) => {
  if (req.params.id === req.admin.id) return res.status(400).json({ error: 'cannot_delete_self' })
  const target = await one('SELECT * FROM admin_users WHERE id = $1', [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  if (req.admin.role === 'sto_admin' && (target.role !== 'master' || target.shop_id !== req.admin.shop_id)) {
    return res.status(403).json({ error: 'forbidden' })
  }
  // No physical deletion: a master becomes inactive, a user is blocked — history stays intact.
  await query('UPDATE admin_users SET is_active = false WHERE id = $1', [req.params.id])
  await query('DELETE FROM admin_sessions WHERE admin_id = $1', [req.params.id])
  await logAudit(req.admin, {
    shopId: target.shop_id,
    entity: target.role === 'master' ? 'employee' : 'user',
    entityId: target.id,
    message: `${target.full_name || target.username}: ${target.role === 'master' ? 'неактивен' : 'заблокирован'} (вместо удаления)`,
  })
  res.json({ ok: true, deactivated: true })
})

// Sends the employee a link to set their own password — a convenience alternative to the admin
// typing/sharing a temp password by hand. Reuses the account's existing password until accepted.
employeesRouter.post('/:id/invite', async (req, res) => {
  const target = await one('SELECT * FROM admin_users WHERE id = $1', [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  if (req.admin.role === 'sto_admin' && (target.role !== 'master' || target.shop_id !== req.admin.shop_id)) {
    return res.status(403).json({ error: 'forbidden' })
  }
  // Masters don't log in, so there's no password for them to set via an invite link.
  if (target.role === 'master') return res.status(400).json({ error: 'master_no_login' })
  if (!target.email) return res.status(400).json({ error: 'no_email' })

  const token = randomToken()
  await query('UPDATE admin_users SET invite_token = $1, invite_expires_at = now() + $2 * interval \'1 millisecond\' WHERE id = $3', [
    token,
    INVITE_TTL_MS,
    req.params.id,
  ])
  await sendEmployeeInviteEmail(target.email, {
    fullName: target.full_name,
    inviteUrl: `https://avto.komissarovka.ru/admin/invite/${token}`,
  })
  res.json({ ok: true })
})

// Which services this master performs. Empty list = capable of everything (see schema.sql note).
employeesRouter.get('/:id/services', async (req, res) => {
  const target = await one("SELECT * FROM admin_users WHERE id = $1 AND role = 'master'", [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  const rows = await many('SELECT service_id FROM master_services WHERE master_id = $1', [req.params.id])
  res.json({ serviceIds: rows.map((r) => r.service_id) })
})

employeesRouter.put('/:id/services', async (req, res) => {
  const target = await one("SELECT * FROM admin_users WHERE id = $1 AND role = 'master'", [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  if (req.admin.role === 'sto_admin' && target.shop_id !== req.admin.shop_id) {
    return res.status(403).json({ error: 'forbidden' })
  }
  const serviceIds = Array.isArray(req.body?.serviceIds) ? req.body.serviceIds : []
  await query('DELETE FROM master_services WHERE master_id = $1', [req.params.id])
  for (const serviceId of serviceIds) {
    await query('INSERT INTO master_services (master_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.params.id, serviceId])
  }
  const titles = serviceIds.length ? (await many('SELECT title FROM service_types WHERE id = ANY($1::text[]) ORDER BY title', [serviceIds])).map((r) => r.title) : []
  await logAudit(req.admin, {
    shopId: target.shop_id,
    entity: 'employee',
    entityId: target.id,
    message: `${target.full_name || target.username}: услуги — ${titles.length ? titles.join(', ') : 'все'}`,
  })
  res.json({ serviceIds })
})

// Every branch a master works in — body: { shopIds: [...] }. The home shop (admin_users.shop_id)
// always stays; the rest are stored in master_shops. Only the main admin can spread a master
// across branches, since that reaches into other sto_admins' shops.
employeesRouter.put('/:id/shops', requireRole('admin'), async (req, res) => {
  const target = await one("SELECT * FROM admin_users WHERE id = $1 AND role = 'master'", [req.params.id])
  if (!target) return res.status(404).json({ error: 'not_found' })
  const requested = Array.isArray(req.body?.shopIds) ? req.body.shopIds.map(String) : []
  const known = new Set((await many('SELECT id FROM shops')).map((r) => r.id))
  if (!requested.every((id) => known.has(id))) return res.status(400).json({ error: 'invalid_shop' })
  await query('DELETE FROM master_shops WHERE master_id = $1', [req.params.id])
  for (const shopId of requested) {
    if (shopId === target.shop_id) continue
    await query('INSERT INTO master_shops (master_id, shop_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.params.id, shopId])
  }
  const names = (await many('SELECT name FROM shops WHERE id = ANY($1::text[]) ORDER BY name', [[target.shop_id, ...requested].filter(Boolean)])).map((r) => r.name)
  await logAudit(req.admin, { shopId: target.shop_id, entity: 'employee', entityId: target.id, message: `${target.full_name || target.username}: филиалы — ${names.join(', ')}` })
  const row = await one(`${SELECT_EMPLOYEE} WHERE e.id = $1`, [req.params.id])
  res.json(toEmployee(row))
})
