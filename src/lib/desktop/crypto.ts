import { createHmac, randomBytes, randomInt } from 'node:crypto'

// No 0/O, 1/I/L to avoid misreading.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** A human-friendly one-time access code like "K7QM-2XPA-9RTD" (~59 bits). */
export function generateAccessCode(): string {
  let raw = ''
  for (let i = 0; i < 12; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`
}

/** Accepts codes typed with spaces, dashes or lowercase. */
export function normalizeAccessCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function isWellFormedCode(input: string): boolean {
  const c = normalizeAccessCode(input)
  return c.length === 12 && [...c].every((ch) => CODE_ALPHABET.includes(ch))
}

/** Keyed hash so a leaked database can't be used to check guesses offline. */
export function hashSecret(secret: string, value: string, purpose: 'code' | 'refresh'): string {
  return createHmac('sha256', secret).update(`${purpose}:${value}`).digest('base64url')
}

export function hashAccessCode(secret: string, code: string): string {
  return hashSecret(secret, normalizeAccessCode(code), 'code')
}

export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url')
}

export const CODE_TTL_DAYS = 7
export function codeExpiry(now = new Date()): Date {
  return new Date(now.getTime() + CODE_TTL_DAYS * 24 * 60 * 60 * 1000)
}
