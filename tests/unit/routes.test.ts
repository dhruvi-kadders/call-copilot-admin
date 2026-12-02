import { beforeEach, describe, expect, it, vi } from 'vitest'

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-placeholder-123456'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-placeholder-123456'
process.env.APP_JWT_SECRET = 's'.repeat(40)

const rpc = vi.fn()
// Rejections go through a plain function: vitest reports rejected vi.fn results as test errors.
let rpcOverride: ((...a: unknown[]) => Promise<unknown>) | null = null
let runningSession: unknown = { id: 'usage-1', status: 'running' }

vi.mock('@/lib/supabase/service', () => {
  const query = () => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'order', 'limit']) q[m] = () => q
    q.maybeSingle = async () => ({ data: runningSession })
    q.single = async () => ({ data: { full_name: 'Priya', email: 'p@x.com', minutes: 30 } })
    return q
  }
  return { rpc: (...a: unknown[]) => (rpcOverride ? rpcOverride(...a) : rpc(...a)), serviceClient: () => ({ from: query }) }
})
vi.mock('@/lib/settings', () => ({
  getAppSettings: async () => ({ answer_model: 'claude-sonnet-4-5', fast_model: 'claude-haiku-4-5', stt_model: 'nova-3', default_voice: 'aura-2-thalia-en' }),
  desktopSettings: () => ({})
}))
vi.mock('@/lib/providers/keys', () => ({ getProviderKey: async () => 'sk-ant-org-key', clearProviderKeyCache: () => undefined }))

const { signAccessToken } = await import('@/lib/desktop/tokens')
const { POST: claude } = await import('@/app/api/v1/anthropic/v1/messages/route')
const { POST: redeem } = await import('@/app/api/v1/auth/redeem/route')

const ctx = { params: Promise.resolve({}) }
async function bearer() {
  return `Bearer ${await signAccessToken(process.env.APP_JWT_SECRET!, { userId: 'user-1', deviceId: 'device-1234' })}`
}

describe('Claude proxy route', () => {
  beforeEach(() => {
    rpc.mockReset()
    runningSession = { id: 'usage-1', status: 'running' }
  })

  it('requires a valid desktop token', async () => {
    const res = await claude(new Request('http://x/api', { method: 'POST', body: '{}' }), ctx as never)
    expect(res.status).toBe(401)
  })

  it('refuses when the candidate has no running session', async () => {
    rpc.mockResolvedValue(true)
    runningSession = null
    const res = await claude(new Request('http://x/api', { method: 'POST', headers: { authorization: await bearer() }, body: JSON.stringify({ messages: [] }) }), ctx as never)
    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe('no_session')
  })

  it('forwards with the org key and the configured fast model, streaming the body back', async () => {
    rpc.mockResolvedValue(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('event: message_start\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } }))
    const res = await claude(
      new Request('http://x/api', {
        method: 'POST',
        headers: { authorization: await bearer(), 'x-cc-model-role': 'fast' },
        body: JSON.stringify({ model: 'claude-opus-4-5', max_tokens: 120, stream: true, messages: [{ role: 'user', content: 'hi' }] })
      }),
      ctx as never
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/event-stream')
    expect(await res.text()).toContain('message_start')
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    expect((init!.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-org-key')
    expect(JSON.parse(init!.body as string)).toMatchObject({ model: 'claude-haiku-4-5', max_tokens: 120 })
    fetchSpy.mockRestore()
  })

  it('reports a rejected org key as a service problem, not a user error', async () => {
    rpc.mockResolvedValue(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }))
    const res = await claude(new Request('http://x/api', { method: 'POST', headers: { authorization: await bearer() }, body: JSON.stringify({ messages: [] }) }), ctx as never)
    expect(res.status).toBe(503)
    expect(rpc).toHaveBeenCalledWith('record_key_check', expect.objectContaining({ p_provider: 'anthropic', p_ok: false }))
    fetchSpy.mockRestore()
  })
})

describe('redeem route', () => {
  beforeEach(() => {
    rpc.mockReset()
    rpcOverride = null
  })

  it('exchanges a code for tokens', async () => {
    rpc.mockResolvedValue('user-1')
    const res = await redeem(new Request('http://x/api', { method: 'POST', body: JSON.stringify({ code: 'k7qm-2xpa-9rtd', deviceId: 'device-1234' }) }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ expiresIn: 900, user: { id: 'user-1', name: 'Priya' } })
    expect(body.refreshToken).toHaveLength(43)
    const call = rpc.mock.calls[0]!
    expect(call[0]).toBe('redeem_code')
    expect((call[1] as Record<string, string>).p_code_hash).not.toContain('K7QM')
  })

  it('rejects malformed codes without touching the database', async () => {
    const res = await redeem(new Request('http://x/api', { method: 'POST', body: JSON.stringify({ code: 'OOOO-0000-1111', deviceId: 'device-1234' }) }))
    expect(res.status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns the database error as a safe message', async () => {
    const { AppError } = await import('@/lib/errors')
    rpcOverride = async () => {
      throw new AppError('device_mismatch', 403, 'This account is already linked to another computer.')
    }
    const res = await redeem(new Request('http://x/api', { method: 'POST', body: JSON.stringify({ code: 'K7QM-2XPA-9RTD', deviceId: 'device-9999' }) }))
    expect(res.status).toBe(403)
    expect((await res.json()).error.code).toBe('device_mismatch')
  })
})
