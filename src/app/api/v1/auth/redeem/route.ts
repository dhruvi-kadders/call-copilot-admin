import { hashAccessCode, hashSecret, isWellFormedCode, newRefreshToken } from '@/lib/desktop/crypto'
import { redeemSchema } from '@/lib/desktop/schemas'
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from '@/lib/desktop/tokens'
import { serverEnv } from '@/lib/env'
import { AppError } from '@/lib/errors'
import { errorResponse, json, parseJson } from '@/lib/http'
import { RateLimiter } from '@/lib/rate-limit'
import { rpc, serviceClient } from '@/lib/supabase/service'

const limiter = new RateLimiter(10, 15 * 60_000)

/** Access code -> device-bound tokens. The code works once. */
export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
    if (!limiter.take(ip)) throw new AppError('rate_limited', 429, 'Too many attempts. Try again in a few minutes.')
    const { code, deviceId } = await parseJson(req, redeemSchema)
    if (!isWellFormedCode(code)) throw new AppError('invalid_code', 401, 'This access code is invalid or has expired.')
    const secret = serverEnv().APP_JWT_SECRET
    const refreshToken = newRefreshToken()
    const userId = await rpc<string>('redeem_code', {
      p_code_hash: hashAccessCode(secret, code),
      p_device_id: deviceId,
      p_refresh_hash: hashSecret(secret, refreshToken, 'refresh')
    })
    const accessToken = await signAccessToken(secret, { userId, deviceId })
    const { data: profile } = await serviceClient().from('profiles').select('full_name, email, allow_own_keys').eq('id', userId).single()
    return json({
      accessToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken,
      user: { id: userId, name: profile?.full_name ?? '', email: profile?.email ?? '' },
      allowOwnKeys: profile?.allow_own_keys === true
    })
  } catch (err) {
    return errorResponse(err)
  }
}
