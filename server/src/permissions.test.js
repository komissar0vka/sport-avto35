import { describe, it, expect } from 'vitest'
import { can, logicalRole, permissionsOf } from './permissions.js'

const u = (role, extra = {}) => ({ role, is_owner: false, permissions_override: {}, ...extra })

describe('permissions', () => {
  it('maps DB roles onto logical roles', () => {
    expect(logicalRole(u('admin', { is_owner: true }))).toBe('SUPER_ADMIN')
    expect(logicalRole(u('admin'))).toBe('MANAGER')
    expect(logicalRole(u('sto_admin'))).toBe('STO_ADMIN')
    expect(logicalRole(u('call_center'))).toBe('CALL_CENTER')
    expect(logicalRole(u('manager'))).toBe('MANAGER_SELECTION')
    expect(logicalRole(u('master'))).toBeNull()
  })
  it('руководитель sees everything except finance and permission management', () => {
    expect(can(u('admin'), 'schedule.edit')).toBe(true)
    expect(can(u('admin'), 'finance.view')).toBe(false)
    expect(can(u('admin'), 'users.permissions')).toBe(false)
  })
  it('call centre books and chats but cannot touch schedules, masters or users', () => {
    const cc = u('call_center')
    expect(can(cc, 'bookings.edit')).toBe(true)
    expect(can(cc, 'chats.use')).toBe(true)
    for (const p of ['schedule.edit', 'employees.edit', 'users.view', 'services.edit']) expect(can(cc, p)).toBe(false)
  })
  it('per-user overrides grant and revoke on top of the role', () => {
    const x = u('admin', { permissions_override: { grant: ['finance.view'], revoke: ['services.edit', 'nonsense'] } })
    expect(can(x, 'finance.view')).toBe(true)
    expect(can(x, 'services.edit')).toBe(false)
  })
  it('the owner cannot be locked out by overrides; masters have no permissions', () => {
    expect(can(u('admin', { is_owner: true, permissions_override: { revoke: ['users.invite'] } }), 'users.invite')).toBe(true)
    expect(permissionsOf(u('master'))).toEqual([])
  })
})
