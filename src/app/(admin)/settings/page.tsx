import type { Metadata } from 'next'
import { requireSuperAdminPage } from '@/lib/auth/admin'
import { userClient } from '@/lib/supabase/server'
import type { AppSettings, ProviderKey } from '@/lib/types'
import { SettingsView } from './SettingsView'

export const metadata: Metadata = { title: 'Settings' }

export default async function SettingsPage() {
  await requireSuperAdminPage()
  const supabase = await userClient()
  const [{ data: keys }, { data: settings }, { data: people }] = await Promise.all([
    supabase.from('provider_keys').select('provider, last4, status, last_checked_at, last_error, updated_by, updated_at').returns<ProviderKey[]>(),
    supabase.from('app_settings').select('*').eq('id', 1).single<AppSettings>(),
    supabase.from('profiles').select('id, full_name').in('role', ['admin', 'super_admin'])
  ])
  const names = Object.fromEntries((people ?? []).map((p) => [p.id, p.full_name as string]))
  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Organisation API keys and default models. Keys are stored encrypted on the server and never sent to the desktop app.</p>
        </div>
      </div>
      <SettingsView keys={(keys ?? []).map((k) => ({ ...k, updatedByName: k.updated_by ? names[k.updated_by] ?? null : null }))} settings={settings!} />
    </main>
  )
}
