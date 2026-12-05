import { requireRunningSession } from '@/lib/desktop/auth'
import { desktopRoute } from '@/lib/desktop/route'
import { speakSchema } from '@/lib/desktop/schemas'
import { AppError } from '@/lib/errors'
import { parseJson } from '@/lib/http'
import { DEEPGRAM_API, isAllowedVoice } from '@/lib/providers/deepgram'
import { getProviderKey } from '@/lib/providers/keys'
import { RateLimiter } from '@/lib/rate-limit'
import { getAppSettings } from '@/lib/settings'

export const maxDuration = 60
const limiter = new RateLimiter(60, 60_000)
const previewLimiter = new RateLimiter(10, 60_000)
const PREVIEW_MAX_CHARS = 300

/**
 * Text-to-speech for the mock interviewer: streams raw 16-bit PCM (linear16, no container).
 * Needs a running session, except short voice previews on the setup screen (rate-limited).
 */
export const POST = desktopRoute(async (req, { userId }) => {
  if (!limiter.take(userId)) throw new AppError('rate_limited', 429, 'Too many requests.')
  const { text, voice, sampleRate } = await parseJson(req, speakSchema)
  const running = await requireRunningSession(userId).then(
    () => true,
    () => false
  )
  if (!running) {
    if (text.length > PREVIEW_MAX_CHARS) throw new AppError('no_session', 409, 'Start a session first.')
    if (!previewLimiter.take(userId)) throw new AppError('rate_limited', 429, 'Too many voice previews. Try again in a minute.')
  }
  const [key, settings] = await Promise.all([getProviderKey('deepgram'), getAppSettings()])
  const model = voice && isAllowedVoice(voice) ? voice : settings.default_voice
  const url = `${DEEPGRAM_API}/v1/speak?model=${encodeURIComponent(model)}&encoding=linear16&sample_rate=${sampleRate}&container=none`
  const upstream = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: req.signal
  })
  if (!upstream.ok || !upstream.body) throw new AppError('upstream', 502, 'Speech failed. Try again.')
  return new Response(upstream.body, {
    headers: { 'content-type': 'application/octet-stream', 'x-sample-rate': String(sampleRate), 'cache-control': 'no-store' }
  })
})
