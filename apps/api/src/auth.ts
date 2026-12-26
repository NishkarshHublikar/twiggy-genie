import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE = 'twiggy_session'
export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000
export const EVAL_TOKEN_TTL_MS = 2 * 60 * 60_000

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hex] = stored.split(':')
  if (!salt || !hex) return false
  const expected = Buffer.from(hex, 'hex')
  const derived = scryptSync(password, salt, expected.length)
  return derived.length === expected.length && timingSafeEqual(derived, expected)
}

export function createOpaqueToken(prefix: 'twg_s_' | 'twg_eval_'): string {
  return prefix + randomBytes(24).toString('base64url')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function extractBearerToken(authorization: string | undefined): string | null {
  if (!authorization) return null
  const match = authorization.match(/^Bearer\s+(\S+)$/i)
  return match ? match[1] : null
}

export function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name && rest.length) return decodeURIComponent(rest.join('='))
  }
  return null
}

export function buildSessionCookie(token: string, maxAgeSeconds: number, secure = false): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function validateEmail(email: unknown): string {
  if (typeof email !== 'string') throw new Error('Enter a valid email address.')
  const normalized = email.trim().toLowerCase()
  if (normalized.length < 5 || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Enter a valid email address.')
  }
  return normalized
}

export function validatePassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new Error('Password must be between 8 and 128 characters.')
  }
  return password
}

export function validateName(name: unknown): string {
  if (typeof name !== 'string') throw new Error('Enter your name.')
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 80) throw new Error('Name must be between 1 and 80 characters.')
  return trimmed
}

export function isSecureRequest(headers: Record<string, string | string[] | undefined>): boolean {
  const proto = headers['x-forwarded-proto']
  const value = Array.isArray(proto) ? proto[0] : proto
  return value === 'https'
}
