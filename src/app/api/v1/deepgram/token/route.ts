import { requireRunningSession } from '@/lib/desktop/auth'
import { desktopRoute } from '@/lib/desktop/route'
import { AppError } from '@/lib/errors'
import { json } from '@/lib/http'
import { DeepgramGrantError, grantDeepgramToken } from '@/lib/providers/deepgram'
import { clearProviderKeyCache, getProviderKey } from '@/lib/providers/keys'
import { rpc } from '@/lib/supabase/service'
import { RateLimiter } from '@/lib/rate-limit'
import { getAppSettings } from '@/lib/settings'

const limiter = new RateLimiter(30, 60_000)

/**
 * A 30-second Deepgram token. The desktop opens its WebSocket straight to
 * Deepgram with "Authorization: Bearer <token>"; the connection stays open
 * after the token expires. Ask for a new token for each (re)connect.
 */
export const POST = desktopRoute(async (_req, { userId }) => {
  if (!limiter.take(userId)) throw new AppError('rate_limited', 429, 'Too many requests.')
  await requireRunningSession(userId)
  const [key, settings] = await Promise.all([getProviderKey('deepgram'), getAppSettings()])
  try {
    const token = await grantDeepgramToken(key)
    return json({ ...token, sttModel: settings.stt_model, voice: settings.default_voice })
  } catch (e) {
    console.error('[deepgram] token grant failed', e instanceof Error ? e.message : e)
    if (e instanceof DeepgramGrantError && (e.status === 401 || e.status === 403)) {
      // A key problem only a super admin can fix: flag it in Settings.
      clearProviderKeyCache('deepgram')
      await rpc('record_key_check', { p_provider: 'deepgram', p_ok: false, p_error: e.advice }).catch(() => undefined)
      throw new AppError('key_rejected', 503, 'Speech services are not set up correctly. Ask your admin to check the Deepgram key in Settings.')
    }
    throw new AppError('upstream', 502, 'Could not start speech services. Try again.')
  }
})
