import 'server-only'
import { AppError } from '../errors'
import { rpc } from '../supabase/service'

export type Provider = 'anthropic' | 'deepgram'
const cache = new Map<Provider, { at: number; key: string }>()
const TTL_MS = 60_000

/** Org API key from Vault, cached briefly so a replaced key takes effect within a minute. */
export async function getProviderKey(provider: Provider): Promise<string> {
  const hit = cache.get(provider)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.key
  const key = await rpc<string | null>('get_provider_key', { p_provider: provider })
  if (!key) throw new AppError('key_missing', 503, `The ${provider === 'anthropic' ? 'Claude' : 'Deepgram'} API key has not been set up yet. Ask a super admin.`)
  cache.set(provider, { at: Date.now(), key })
  return key
}

export function clearProviderKeyCache(provider?: Provider): void {
  if (provider) cache.delete(provider)
  else cache.clear()
}
