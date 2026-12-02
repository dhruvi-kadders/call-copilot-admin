export const ANTHROPIC_API = 'https://api.anthropic.com'
export const ANTHROPIC_VERSION = '2023-06-01'

export type ModelRole = 'answer' | 'fast'

/** Max output tokens a desktop request may ask for. */
export const MAX_OUTPUT_TOKENS = 4096

/**
 * Builds the upstream Messages API body: the server decides the model (from
 * Settings) and caps max_tokens; everything else is passed through.
 */
export function buildUpstreamBody(
  body: Record<string, unknown>,
  role: ModelRole,
  models: { answer: string; fast: string }
): Record<string, unknown> {
  const requested = typeof body.max_tokens === 'number' ? body.max_tokens : 1024
  return {
    ...body,
    model: role === 'fast' ? models.fast : models.answer,
    max_tokens: Math.max(1, Math.min(MAX_OUTPUT_TOKENS, Math.floor(requested)))
  }
}

export function parseModelRole(value: string | null): ModelRole {
  return value === 'fast' ? 'fast' : 'answer'
}

/** Cheap call that proves a key works (lists models; no tokens used). */
export async function testAnthropicKey(key: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetchImpl(`${ANTHROPIC_API}/v1/models?limit=1`, {
      headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
      signal: AbortSignal.timeout(10_000)
    })
    if (res.ok) return { ok: true }
    return { ok: false, error: res.status === 401 ? 'Key was rejected (401).' : `Anthropic returned ${res.status}.` }
  } catch {
    return { ok: false, error: 'Could not reach Anthropic.' }
  }
}
