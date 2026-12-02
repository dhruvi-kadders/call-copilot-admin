import { timingSafeEqual } from 'node:crypto'
import { serverEnv } from '@/lib/env'
import { errorResponse, json } from '@/lib/http'
import { testAnthropicKey } from '@/lib/providers/anthropic'
import { testDeepgramKey } from '@/lib/providers/deepgram'
import { clearProviderKeyCache } from '@/lib/providers/keys'
import { rpc, serviceClient } from '@/lib/supabase/service'

function authorized(req: Request): boolean {
  const secret = serverEnv().CRON_SECRET
  if (!secret) return false
  const got = Buffer.from(req.headers.get('authorization') ?? '')
  const want = Buffer.from(`Bearer ${secret}`)
  return got.length === want.length && timingSafeEqual(got, want)
}

/** Vercel Cron (every 15 min): re-tests the org API keys so Settings shows a failing key. */
export async function GET(req: Request) {
  try {
    if (!authorized(req)) return json({ error: { code: 'unauthorized', message: 'Unauthorized' } }, { status: 401 })
    const { data } = await serviceClient().from('provider_keys').select('provider')
    const results: Record<string, boolean> = {}
    for (const { provider } of data ?? []) {
      const key = await rpc<string>('get_provider_key', { p_provider: provider })
      const r = provider === 'anthropic' ? await testAnthropicKey(key) : await testDeepgramKey(key)
      await rpc('record_key_check', { p_provider: provider, p_ok: r.ok, p_error: r.error ?? null })
      if (!r.ok) clearProviderKeyCache(provider)
      results[provider] = r.ok
    }
    return json({ checked: results })
  } catch (err) {
    return errorResponse(err)
  }
}
