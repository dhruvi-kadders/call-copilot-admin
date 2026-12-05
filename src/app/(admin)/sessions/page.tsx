import type { Metadata } from 'next'
import Link from 'next/link'
import { adminWith } from '@/lib/auth/admin'
import { can } from '@/lib/permissions'
import { NoAccess } from '@/components/NoAccess'
import { userClient } from '@/lib/supabase/server'
import type { UsageSession } from '@/lib/types'
import { SessionsTable, type SessionRow } from './SessionsTable'

export const metadata: Metadata = { title: 'Sessions' }

/** All candidates' live calls and mock interviews. Search and sort happen in the browser, as in the desktop app. */
export default async function SessionsPage(props: { searchParams: Promise<{ filter?: string }> }) {
  const { filter } = await props.searchParams
  const { admin, allowed } = await adminWith('view_sessions')
  if (!allowed) {
    return (
      <main className="page">
        <div className="page-head"><div><h1>Sessions</h1></div></div>
        <section className="card"><NoAccess what="sessions" /></section>
      </main>
    )
  }
  const supabase = await userClient()
  let query = supabase.from('usage_sessions').select('*').order('started_at', { ascending: false }).limit(500)
  if (filter === 'live') query = query.eq('status', 'running')
  if (filter === 'mock' || filter === 'live-call') query = query.eq('kind', filter === 'mock' ? 'mock' : 'live')
  const [{ data: sessions }, { data: people }, { count: liveCount }] = await Promise.all([
    query.returns<UsageSession[]>(),
    supabase.from('profiles').select('id, full_name, email').eq('role', 'candidate'),
    supabase.from('usage_sessions').select('id', { count: 'exact', head: true }).eq('status', 'running')
  ])
  const who = new Map((people ?? []).map((p) => [p.id as string, p as { full_name: string; email: string }]))
  const rows: SessionRow[] = (sessions ?? []).map((s) => ({
    ...s,
    candidateName: who.get(s.user_id)?.full_name ?? 'Candidate',
    candidateEmail: who.get(s.user_id)?.email ?? ''
  }))
  const tabs = [
    { key: undefined, label: 'All' },
    { key: 'live', label: `Live now${liveCount ? ` (${liveCount})` : ''}` },
    { key: 'live-call', label: 'Live calls' },
    { key: 'mock', label: 'Mock interviews' }
  ]

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Sessions</h1>
          <p>Every candidate&apos;s live calls and mock interviews. Open one to see the transcript and AI answers.</p>
        </div>
      </div>
      <section className="card">
        <nav className="tabs" aria-label="Filter sessions">
          {tabs.map((t) => (
            <Link key={t.label} className="tab" href={t.key ? `/sessions?filter=${t.key}` : '/sessions'} aria-current={filter === t.key ? 'page' : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        <SessionsTable rows={rows} canTranscripts={can(admin, 'view_transcripts')} />
      </section>
    </main>
  )
}
