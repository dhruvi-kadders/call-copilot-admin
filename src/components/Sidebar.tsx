'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { can } from '@/lib/permissions'
import type { AdminUser } from '@/lib/types'
import { Icon, type IconName } from './Icon'

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
}

function SideLink({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  const path = usePathname()
  const active = path === href || path.startsWith(href + '/')
  return (
    <Link className="side-link" href={href} aria-current={active ? 'page' : undefined}>
      <Icon name={icon} size={17} />
      {label}
    </Link>
  )
}

export function Sidebar({ admin }: { admin: AdminUser }) {
  const isSuper = admin.role === 'super_admin'
  return (
    <aside className="sidebar" aria-label="Admin navigation">
      <Link href="/candidates" className="brand">
        <span className="brand-mark"><Icon name="sparkle" size={16} strokeWidth={2.2} /></span>
        <strong>Call Copilot</strong>
        <span className="brand-badge">AI</span>
      </Link>
      <nav aria-label="Main" style={{ display: 'contents' }}>
        <SideLink href="/candidates" icon="users" label="Candidates" />
        {can(admin, 'view_sessions') && <SideLink href="/sessions" icon="pulse" label="Sessions" />}
        {isSuper && (
          <>
            <span className="side-section">Super admin</span>
            <SideLink href="/admins" icon="shield" label="Admins" />
            <SideLink href="/settings" icon="settings" label="Settings" />
          </>
        )}
      </nav>
      <div className="side-user">
        <span className={`avatar ${isSuper ? 'super' : ''}`} aria-hidden="true">{initials(admin.fullName)}</span>
        <span className="who">
          <strong>{admin.fullName}</strong>
          <span>{isSuper ? 'Super admin' : 'Admin'}</span>
        </span>
        <form action="/auth/signout" method="post">
          <button className="btn btn-icon" aria-label="Sign out" title="Sign out"><Icon name="logout" size={15} /></button>
        </form>
      </div>
    </aside>
  )
}
