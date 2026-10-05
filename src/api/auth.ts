// Real backend client (not mocked) — talks to the Node/Express auth service
// proxied by nginx under /api/auth/*. See server/src for the implementation.
import type { ID } from '../types'

export interface AuthUser {
  id: ID
  email: string
  name: string | null
  phone: string | null
  referralSource: string | null
  onboarded: boolean
  bonusBalance: number
  marketingConsent: boolean
  manualCardNumber: string | null
}

export type AuthErrorCode =
  | 'invalid_email'
  | 'consent_required'
  | 'too_many_requests'
  | 'resend_cooldown'
  | 'invalid_request'
  | 'code_expired'
  | 'too_many_attempts'
  | 'invalid_code'
  | 'email_send_failed'
  | 'not_authenticated'
  | 'invalid_phone'
  | 'network_error'

export class AuthError extends Error {
  code: AuthErrorCode
  constructor(code: AuthErrorCode) {
    super(code)
    this.code = code
  }
}

async function parseOrThrow<T>(res: Response): Promise<T> {
  let body: any = null
  try {
    body = await res.json()
  } catch {
    // ignore
  }
  if (!res.ok) {
    throw new AuthError((body?.error as AuthErrorCode) ?? 'network_error')
  }
  return body as T
}

export async function requestCode(email: string, consent: boolean): Promise<void> {
  const res = await fetch('/api/auth/request-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, consent }),
  })
  await parseOrThrow(res)
}

export async function verifyCode(email: string, code: string): Promise<AuthUser> {
  const res = await fetch('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, code }),
  })
  const data = await parseOrThrow<{ user: AuthUser }>(res)
  return data.user
}

export async function getMe(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/me', { credentials: 'include' })
  if (res.status === 401) return null
  const data = await parseOrThrow<{ user: AuthUser }>(res)
  return data.user
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
}

export async function updateProfile(patch: {
  name?: string
  phone?: string
  referralSource?: string
  completeOnboarding?: boolean
  marketingConsent?: boolean
  manualCardNumber?: string
}): Promise<AuthUser> {
  const res = await fetch('/api/auth/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(patch),
  })
  const data = await parseOrThrow<{ user: AuthUser }>(res)
  return data.user
}
