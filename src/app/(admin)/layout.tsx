import type { ReactNode } from 'react'
import { Sidebar } from '@/components/Sidebar'
import { requireAdminPage } from '@/lib/auth/admin'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdminPage()
  return (
    <div className="shell">
      <Sidebar admin={admin} />
      <div className="content">{children}</div>
    </div>
  )
}
