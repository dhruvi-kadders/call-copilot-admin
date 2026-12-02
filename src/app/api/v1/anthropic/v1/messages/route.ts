import { requireRunningSession } from '@/lib/desktop/auth'
import { desktopRoute } from '@/lib/desktop/route'
import { AppError } from '@/lib/errors'
import { parseJson } from '@/lib/http'
import { ANTHROPIC_API, ANTHROPIC_VERSION, buildUpstreamBody, parseModelRole } from '@/lib/providers/anthropic'
import { clearProviderKeyCache, getProviderKey } from '@/lib/providers/keys'
import { RateLimiter } from '@/lib/rate-limit'
import { getAppSettings } from '@/lib/settings'
import { rpc } from '@/lib/supabase/service'
import { z } from 'zod'

export const maxDuration = 300

const limiter = new RateLimiter(120, 60_000)
const bodySchema = z.record(z.string(), z.unknown()).refine((b) => Array.isArray(b.messages), 'messages is required')

/**
 * Claude proxy for the desktop app (Anthropic SDK with baseURL pointing here).
 * The model comes from Settings: send "x-cc-model-role: fast" for the fast
 * model, otherwise the answer model is used. Streams the response back as-is.
 */
export const POST = desktopRoute(async (req, { userId }) => {
  if (!limiter.take(userId)) throw new AppError('rate_limited', 429, 'Too many requests. Slow down a little.')
  await requireRunningSession(userId)
  const body = await parseJson(req, bodySchema, 4_000_000)
  const [settings, key] = await Promise.all([getAppSettings(), getProviderKey('anthropic')])
  const upstreamBody = buildUpstreamBody(body, parseModelRole(req.headers.get('x-cc-model-role')), {
    answer: settings.answer_model,
    fast: settings.fast_model
  })

  const upstream = await fetch(`${ANTHROPIC_API}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
    body: JSON.stringify(upstreamBody),
    signal: req.signal
  })

  if (upstream.status === 401 || upstream.status === 403) {
    clearProviderKeyCache('anthropic')
    await rpc('record_key_check', { p_provider: 'anthropic', p_ok: false, p_error: `Rejected during a request (${upstream.status})` }).catch(() => undefined)
    throw new AppError('key_rejected', 503, 'The Claude API key was rejected. Ask a super admin to check Settings.')
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store',
      ...(upstream.headers.get('request-id') ? { 'request-id': upstream.headers.get('request-id')! } : {})
    }
  })
})
