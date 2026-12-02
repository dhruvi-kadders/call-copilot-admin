import { jwtVerify, SignJWT } from 'jose'

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60
const ISSUER = 'call-copilot-admin'
const AUDIENCE = 'call-copilot-desktop'

export interface DesktopClaims {
  userId: string
  deviceId: string
}

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret)
}

export async function signAccessToken(secret: string, claims: DesktopClaims, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000)
  return new SignJWT({ dev: claims.deviceId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(iat)
    .setExpirationTime(iat + ACCESS_TOKEN_TTL_SECONDS)
    .sign(key(secret))
}

/** Returns the claims, or null for any invalid/expired token. */
export async function verifyAccessToken(secret: string, token: string): Promise<DesktopClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] })
    if (typeof payload.sub !== 'string' || typeof payload.dev !== 'string') return null
    return { userId: payload.sub, deviceId: payload.dev }
  } catch {
    return null
  }
}
