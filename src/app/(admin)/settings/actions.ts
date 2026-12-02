'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runAction, type ActionResult } from '@/lib/actions'
import { requireAdmin } from '@/lib/auth/admin'
import { AppError } from '@/lib/errors'
import { testAnthropicKey } from '@/lib/providers/anthropic'
import { isAllowedVoice, testDeepgramKey } from '@/lib/providers/deepgram'
import { clearProviderKeyCache, type Provider } from '@/lib/providers/keys'
import { clearSettingsCache } from '@/lib/settings'
import { rpc } from '@/lib/supabase/service'

const provider = z.enum(['anthropic', 'deepgram'])
const tester = (p: Provider) => (p === 'anthropic' ? testAnthropicKey : testDeepgramKey)

/** Tests the new key with the provider first; only a working key is saved (to Vault). */
export async function replaceKey(input: { provider: Provider; key: string }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireAdmin({ superAdmin: true })
    const p = provider.parse(input.provider)
    const key = z.string().trim().min(16, 'That key looks too short.').max(400).parse(input.key)
    const result = await tester(p)(key)
    if (!result.ok) throw new AppError('key_test_failed', 400, `Not saved: ${result.error ?? 'the key did not work.'}`)
    await rpc('set_provider_key', { p_actor: actor.id, p_provider: p, p_secret: key })
    clearProviderKeyCache(p)
    revalidatePath('/settings')
    return undefined
  })
}

/** Re-tests the saved key and records the result. */
export async function testSavedKey(p: Provider): Promise<ActionResult<{ ok: boolean; error?: string }>> {
  return runAction(async () => {
    await requireAdmin({ superAdmin: true })
    const name = provider.parse(p)
    const key = await rpc<string | null>('get_provider_key', { p_provider: name })
    if (!key) throw new AppError('key_missing', 400, 'No key saved yet.')
    const result = await tester(name)(key)
    await rpc('record_key_check', { p_provider: name, p_ok: result.ok, p_error: result.error ?? null })
    revalidatePath('/settings')
    return result
  })
}

const modelName = z.string().trim().regex(/^[a-z0-9][a-z0-9.\-]{2,80}$/, 'Invalid model name.')
const settingsSchema = z.object({
  answer_model: modelName,
  fast_model: modelName,
  stt_model: modelName,
  default_voice: z.string().refine(isAllowedVoice, 'Pick a voice from the list.'),
  transcript_retention_days: z.coerce.number().int().min(7).max(3650),
  min_start_minutes: z.coerce.number().int().min(1).max(60)
})

export async function saveSettings(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireAdmin({ superAdmin: true })
    const parsed = settingsSchema.safeParse(input)
    if (!parsed.success) throw new AppError('invalid_request', 400, parsed.error.issues[0]?.message ?? 'Invalid settings.')
    await rpc('update_settings', { p_actor: actor.id, p_settings: parsed.data })
    clearSettingsCache()
    revalidatePath('/settings')
    return undefined
  })
}
