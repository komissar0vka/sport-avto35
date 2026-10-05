import { http } from './client'
import type { AdminRole } from './admin'

// System users (people who log in) — see server/src/users.js. Masters are not users.

export type UserStatus = 'invited' | 'active' | 'blocked' | 'expired' | 'revoked'

export interface SystemUser {
  id: string
  fullName: string
  email?: string
  phone?: string
  role: AdminRole
  isOwner: boolean
  roleLabel: string
  shopId?: string
  shopName?: string
  status: UserStatus
  lastLoginAt?: string
  invitedAt?: string
  invitedBy?: string
  createdAt: string
  canManage: boolean
  logicalRole: string | null
  permissions: string[]
  permissionsOverride: { grant?: string[]; revoke?: string[] }
}

export interface UsersList {
  users: SystemUser[]
  invitableRoles: AdminRole[]
  roleLabels: Record<string, string>
  permissionsCatalog: Record<string, string>
  roleDefaults: Record<string, string[]>
}

export async function getUsers(): Promise<UsersList> {
  return http('/api/admin/users')
}

export interface InviteResult {
  user?: SystemUser
  emailSent: boolean
}

export async function inviteUser(input: { firstName: string; lastName: string; email: string; role: AdminRole; shopId?: string; phone?: string }): Promise<InviteResult> {
  return http('/api/admin/users/invite', { method: 'POST', body: JSON.stringify(input) })
}
export async function resendInvite(id: string): Promise<InviteResult> {
  return http(`/api/admin/users/${encodeURIComponent(id)}/resend`, { method: 'POST' })
}
export async function sendPasswordReset(id: string): Promise<void> {
  await http(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, { method: 'POST' })
}
export async function updateUser(id: string, patch: { role?: AdminRole; shopId?: string | null; isActive?: boolean; fullName?: string; phone?: string }): Promise<{ user: SystemUser }> {
  return http(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export interface InviteInfo {
  username: string
  fullName?: string
  email?: string
  role: AdminRole
  shopName?: string
  kind: 'invite' | 'reset'
}
export async function getInviteInfo(token: string): Promise<InviteInfo> {
  return http(`/api/admin/invite/${encodeURIComponent(token)}`)
}

export async function getInviteLink(id: string): Promise<{ inviteUrl: string; expiresAt: string }> {
  return http(`/api/admin/users/${encodeURIComponent(id)}/invite-link`)
}
export async function revokeInvite(id: string): Promise<{ user: SystemUser }> {
  return http(`/api/admin/users/${encodeURIComponent(id)}/revoke`, { method: 'POST' })
}
export interface LoginEntry {
  at: string
  method: 'password' | 'invite' | 'reset'
  ip?: string
  userAgent?: string
}
export async function getLogins(id: string): Promise<LoginEntry[]> {
  return http(`/api/admin/users/${encodeURIComponent(id)}/logins`)
}
export async function setPermissions(id: string, override: { grant: string[]; revoke: string[] }): Promise<{ user: SystemUser }> {
  return http(`/api/admin/users/${encodeURIComponent(id)}/permissions`, { method: 'PUT', body: JSON.stringify(override) })
}
export async function verifyPassword(password: string): Promise<boolean> {
  try {
    await http('/api/admin/verify-password', { method: 'POST', body: JSON.stringify({ password }) })
    return true
  } catch {
    return false
  }
}

// «Режим мастера»: master-scoped terminal session (server/src/admin.js /terminal/*).
// Passing `headers` replaces http()'s default JSON content type, so JSON calls set it themselves.
const tjson = (token: string) => ({ 'x-terminal-token': token, 'Content-Type': 'application/json' })
export const terminalApi = {
  async start(masterId: string): Promise<string> {
    const r = await http<{ token: string }>('/api/admin/terminal/sessions', { method: 'POST', body: JSON.stringify({ masterId }) })
    return r.token
  },
  end(token: string) {
    return http('/api/admin/terminal/session', { method: 'DELETE', headers: { 'x-terminal-token': token } }).catch(() => undefined)
  },
  bookings(token: string) {
    return http<import('./admin').AdminBooking[]>('/api/admin/terminal/bookings', { headers: { 'x-terminal-token': token } })
  },
  notes(token: string, id: string) {
    return http<import('./admin').BookingNote[]>(`/api/admin/terminal/bookings/${encodeURIComponent(id)}/notes`, { headers: { 'x-terminal-token': token } })
  },
  messages(token: string, id: string) {
    return http<import('./admin').BookingTimelineItem[]>(`/api/admin/terminal/bookings/${encodeURIComponent(id)}/messages`, { headers: { 'x-terminal-token': token } })
  },
  send(token: string, id: string, body: string, attachment?: import('./admin').ChatAttachment) {
    return http<import('./admin').BookingMessage>(`/api/admin/terminal/bookings/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      headers: tjson(token),
      body: JSON.stringify({ body, attachmentUrl: attachment?.url, attachmentType: attachment?.type, attachmentName: attachment?.name }),
    })
  },
  upload(token: string, id: string, file: File) {
    const fd = new FormData()
    fd.append('file', file)
    return http<import('./admin').ChatAttachment>(`/api/admin/terminal/bookings/${encodeURIComponent(id)}/upload`, { method: 'POST', headers: { 'x-terminal-token': token }, body: fd })
  },
  setStatus(token: string, id: string, status: 'arrived' | 'in_progress' | 'completed') {
    return http(`/api/admin/terminal/bookings/${encodeURIComponent(id)}/status`, { method: 'PATCH', headers: tjson(token), body: JSON.stringify({ status }) })
  },
}
