// Role → permissions matrix, plus per-user overrides (admin_users.permissions_override).
//
// The DB keeps its historic role values (admin/sto_admin/call_center/manager); this module maps
// them onto the logical roles the product talks about, so a new role or a "руководитель без
// финансов" is a change here, not a hunt through every route:
//
//   SUPER_ADMIN        role 'admin' + is_owner      — Главный администратор
//   MANAGER            role 'admin'                 — Руководитель
//   STO_ADMIN          role 'sto_admin'             — Администратор СТО (own branch)
//   CALL_CENTER        role 'call_center'           — Колл-центр
//   MANAGER_SELECTION  role 'manager'               — Менеджер по подбору запчастей
//
// Branch scope (sto_admin sees only their shop) is still enforced by each route; permissions say
// *what* someone may do, scope says *where*.

export const PERMISSIONS = {
  'bookings.view': 'Записи — просмотр',
  'bookings.edit': 'Записи — создание и изменение',
  'clients.view': 'Клиенты — просмотр',
  'chats.use': 'Чаты с клиентами',
  'schedule.view': 'График — просмотр',
  'schedule.edit': 'График — изменение',
  'employees.view': 'Мастера — просмотр',
  'employees.edit': 'Мастера — создание и изменение',
  'services.view': 'Услуги — просмотр',
  'services.edit': 'Услуги — изменение',
  'branch.edit': 'Настройки филиала',
  'users.view': 'Пользователи системы — просмотр',
  'users.invite': 'Пользователи системы — приглашение и управление',
  'users.permissions': 'Настройка прав пользователей',
  'history.view': 'История действий',
  'terminal.use': 'Режим мастера',
  'catalog.edit': 'Каталог товаров — подбор, фото, применимость',
  'finance.view': 'Финансы',
}
const ALL = Object.keys(PERMISSIONS)

const STO_WORK = ['bookings.view', 'bookings.edit', 'clients.view', 'chats.use', 'schedule.view', 'services.view', 'employees.view']

export const ROLE_DEFAULTS = {
  SUPER_ADMIN: ALL,
  MANAGER: ALL.filter((p) => !['users.permissions', 'finance.view'].includes(p)),
  STO_ADMIN: [...STO_WORK, 'schedule.edit', 'employees.edit', 'services.edit', 'branch.edit', 'users.view', 'users.invite', 'history.view', 'terminal.use'],
  CALL_CENTER: [...STO_WORK],
  MANAGER_SELECTION: ['catalog.edit'],
}

export const ROLE_TITLES = {
  SUPER_ADMIN: 'Главный администратор',
  MANAGER: 'Руководитель',
  STO_ADMIN: 'Администратор СТО',
  CALL_CENTER: 'Колл-центр',
  MANAGER_SELECTION: 'Менеджер по подбору',
}

export function logicalRole(u) {
  if (u.role === 'admin') return u.is_owner ? 'SUPER_ADMIN' : 'MANAGER'
  if (u.role === 'sto_admin') return 'STO_ADMIN'
  if (u.role === 'call_center') return 'CALL_CENTER'
  if (u.role === 'manager') return 'MANAGER_SELECTION'
  return null
}

export function permissionsOf(u) {
  const role = logicalRole(u)
  if (!role) return []
  if (role === 'SUPER_ADMIN') return ALL // the owner can't be locked out of anything
  const o = u.permissions_override ?? {}
  const set = new Set(ROLE_DEFAULTS[role])
  for (const p of o.grant ?? []) if (PERMISSIONS[p]) set.add(p)
  for (const p of o.revoke ?? []) set.delete(p)
  return [...set]
}

export function can(u, permission) {
  return permissionsOf(u).includes(permission)
}

export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.admin || !can(req.admin, permission)) return res.status(403).json({ error: 'forbidden', permission })
    next()
  }
}
