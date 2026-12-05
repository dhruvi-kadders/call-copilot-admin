import type { Metadata } from 'next'
import { requireSuperAdminPage } from '@/lib/auth/admin'
import { userClient } from '@/lib/supabase/server'
import type { Profile } from '@/lib/types'
import { AdminsView } from './AdminsView'

export const metadata: Metadata = { title: 'Admins' }

export default async function AdminsPage() {
  const me = await requireSuperAdminPage()
  const supabase = await userClient()
  const [{ data: admins }, { data: counts }] = await Promise.all([
    supabase.from('profiles').select('*').in('role', ['admin', 'super_admin']).order('created_at').returns<Profile[]>(),
    supabase.from('profiles').select('created_by').eq('role', 'candidate')
  ])
  const added = new Map<string, number>()
  for (const c of counts ?? []) if (c.created_by) added.set(c.created_by, (added.get(c.created_by) ?? 0) + 1)
  const rows = (admins ?? []).map((a) => ({
    id: a.id,
    name: a.full_name,
    email: a.email,
    role: a.role as 'admin' | 'super_admin',
    status: a.status,
    candidatesAdded: added.get(a.id) ?? 0,
    permissions: a.permissions ?? [],
    isMe: a.id === me.id
  }))
  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Admins</h1>
          <p>Choose what each admin can do. Super admins can do everything, including managing admins and Settings.</p>
        </div>
      </div>
      <AdminsView rows={rows} />
    </main>
  )
}
