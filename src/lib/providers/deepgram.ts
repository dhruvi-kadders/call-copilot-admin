export const DEEPGRAM_API = 'https://api.deepgram.com'
export const DEEPGRAM_TOKEN_TTL_SECONDS = 30

/** Deepgram refused to create a temporary token. */
export class DeepgramGrantError extends Error {
  constructor(public readonly status: number) {
    super(`deepgram grant failed: ${status}`)
  }
  /** What a super admin should do about it. */
  get advice(): string {
    if (this.status === 401) return 'Deepgram rejected the API key. Replace it in Settings.'
    if (this.status === 403)
      return 'The Deepgram key is not allowed to create temporary tokens. Create a key with the Member (or higher) role in the Deepgram console and save it in Settings.'
    if (this.status === 429) return 'Deepgram rate limit reached. Try again in a minute.'
    return `Deepgram returned an error (${this.status}). Try again.`
  }
}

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
  if (!res.ok) throw new DeepgramGrantError(res.status)
  const data = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!data.access_token) throw new Error('deepgram grant: no token')
  return { accessToken: data.access_token, expiresIn: data.expires_in ?? ttlSeconds }
}

/**
 * Proves the key works for what the desktop app needs: creating temporary tokens
 * (used for live speech-to-text). That needs a key with the Member role or higher.
 */
export async function testDeepgramKey(key: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  try {
    await grantDeepgramToken(key, DEEPGRAM_TOKEN_TTL_SECONDS, fetchImpl)
    return { ok: true }
  } catch (e) {
    if (e instanceof DeepgramGrantError) return { ok: false, error: e.advice }
    return { ok: false, error: 'Could not reach Deepgram.' }
  }
}

export function isAllowedVoice(voice: string): boolean {
  return /^aura-2-[a-z]+-en$/.test(voice)
}
