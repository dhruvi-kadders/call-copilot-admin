export const DEEPGRAM_API = 'https://api.deepgram.com'
export const DEEPGRAM_TOKEN_TTL_SECONDS = 30

/** Short-lived JWT the desktop uses to open a Deepgram connection directly. */
export async function grantDeepgramToken(
  key: string,
  ttlSeconds = DEEPGRAM_TOKEN_TTL_SECONDS,
  fetchImpl: typeof fetch = fetch
): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await fetchImpl(`${DEEPGRAM_API}/v1/auth/grant`, {
    method: 'POST',
    headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl_seconds: ttlSeconds }),
    signal: AbortSignal.timeout(10_000)
  })
  if (!res.ok) throw new Error(`deepgram grant failed: ${res.status}`)
  const data = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!data.access_token) throw new Error('deepgram grant: no token')
  return { accessToken: data.access_token, expiresIn: data.expires_in ?? ttlSeconds }
}

export async function testDeepgramKey(key: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetchImpl(`${DEEPGRAM_API}/v1/projects`, {
      headers: { Authorization: `Token ${key}` },
      signal: AbortSignal.timeout(10_000)
    })
    if (res.ok) return { ok: true }
    return { ok: false, error: res.status === 401 || res.status === 403 ? 'Key was rejected.' : `Deepgram returned ${res.status}.` }
  } catch {
    return { ok: false, error: 'Could not reach Deepgram.' }
  }
}

export function isAllowedVoice(voice: string): boolean {
  return /^aura-2-[a-z]+-en$/.test(voice)
}
