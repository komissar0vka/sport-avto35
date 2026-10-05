import crypto from 'node:crypto'

const PEPPER = process.env.SESSION_SECRET || 'dev-only-insecure-pepper'

export function hashWithPepper(value) {
  return crypto.createHmac('sha256', PEPPER).update(value).digest('hex')
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex')
}

export function generateOtpCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0')
}

export function newId() {
  return crypto.randomUUID()
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':')
  const actual = crypto.scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}
