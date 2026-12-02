import 'server-only'
import { serviceClient } from './supabase/service'
import type { AppSettings } from './types'

let cache: { at: number; value: AppSettings } | undefined

/** App-wide defaults (models, voice). Cached for 30 s per instance. */
export async function getAppSettings(): Promise<AppSettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value
  const { data, error } = await serviceClient().from('app_settings').select('*').eq('id', 1).single<AppSettings>()
  if (error || !data) throw new Error('app_settings missing')
  cache = { at: Date.now(), value: data }
  return data
}

export function clearSettingsCache(): void {
  cache = undefined
}

/** The subset the desktop app needs. */
export function desktopSettings(s: AppSettings) {
  return { answerModel: s.answer_model, fastModel: s.fast_model, sttModel: s.stt_model, voice: s.default_voice }
}
