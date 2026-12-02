import { hashSecret, newRefreshToken } from '@/lib/desktop/crypto'
import { refreshSchema } from '@/lib/desktop/schemas'
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from '@/lib/desktop/tokens'
import { serverEnv } from '@/lib/env'
import { errorResponse, json, parseJson } from '@/lib/http'
import { rpc } from '@/lib/supabase/service'

/** Rotates the refresh token and issues a new access token. */
export async function POST(req: Request) {
  try {
    const { refreshToken, deviceId } = await parseJson(req, refreshSchema)
    const secret = serverEnv().APP_JWT_SECRET
    const next = newRefreshToken()
    const userId = await rpc<string>('rotate_refresh', {
      p_old_hash: hashSecret(secret, refreshToken, 'refresh'),
      p_new_hash: hashSecret(secret, next, 'refresh'),
      p_device_id: deviceId
    })
    return json({ accessToken: await signAccessToken(secret, { userId, deviceId }), expiresIn: ACCESS_TOKEN_TTL_SECONDS, refreshToken: next })
  } catch (err) {
    return errorResponse(err)
  }
}
