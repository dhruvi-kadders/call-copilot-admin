import { describe, expect, it } from 'vitest'
import { codeExpiry, generateAccessCode, hashAccessCode, hashSecret, isWellFormedCode, newRefreshToken, normalizeAccessCode } from '@/lib/desktop/crypto'
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken, verifyAccessToken } from '@/lib/desktop/tokens'

const SECRET = 'x'.repeat(40)

describe('access codes', () => {
  it('generates unambiguous codes in XXXX-XXXX-XXXX form', () => {
    const codes = new Set(Array.from({ length: 500 }, generateAccessCode))
    expect(codes.size).toBe(500)
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)
      expect(c).not.toMatch(/[01OIL]/)
      expect(isWellFormedCode(c)).toBe(true)
    }
  })

  it('accepts codes typed loosely and hashes them the same way', () => {
    expect(normalizeAccessCode(' k7qm 2xpa-9rtd ')).toBe('K7QM2XPA9RTD')
    expect(hashAccessCode(SECRET, 'k7qm-2xpa-9rtd')).toBe(hashAccessCode(SECRET, 'K7QM2XPA9RTD'))
    expect(isWellFormedCode('K7QM-2XPA-9RT0')).toBe(false)
    expect(isWellFormedCode('short')).toBe(false)
  })

  it('uses keyed, purpose-separated hashes', () => {
    expect(hashAccessCode(SECRET, 'K7QM2XPA9RTD')).not.toBe(hashAccessCode('y'.repeat(40), 'K7QM2XPA9RTD'))
    expect(hashSecret(SECRET, 'v', 'code')).not.toBe(hashSecret(SECRET, 'v', 'refresh'))
  })

  it('expires codes after 7 days and makes long random refresh tokens', () => {
    const now = new Date('2026-12-01T00:00:00Z')
    expect(codeExpiry(now).toISOString()).toBe('2026-12-08T00:00:00.000Z')
    expect(newRefreshToken()).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
})

describe('desktop access tokens', () => {
  it('round-trips claims', async () => {
    const t = await signAccessToken(SECRET, { userId: 'u1', deviceId: 'dev-1' })
    expect(await verifyAccessToken(SECRET, t)).toEqual({ userId: 'u1', deviceId: 'dev-1' })
  })

  it('rejects expired, tampered and wrongly signed tokens', async () => {
    const old = await signAccessToken(SECRET, { userId: 'u1', deviceId: 'd' }, Date.now() - (ACCESS_TOKEN_TTL_SECONDS + 5) * 1000)
    expect(await verifyAccessToken(SECRET, old)).toBeNull()
    const t = await signAccessToken(SECRET, { userId: 'u1', deviceId: 'd' })
    expect(await verifyAccessToken('z'.repeat(40), t)).toBeNull()
    expect(await verifyAccessToken(SECRET, t.slice(0, -2) + 'aa')).toBeNull()
    expect(await verifyAccessToken(SECRET, 'not-a-token')).toBeNull()
  })
})
