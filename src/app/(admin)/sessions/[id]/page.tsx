import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Icon } from '@/components/Icon'
import { requireAdminPage } from '@/lib/auth/admin'
import { can } from '@/lib/permissions'
import { NoAccess } from '@/components/NoAccess'
import { durationBetween, formatDateTime, hours } from '@/lib/format'
import { userClient } from '@/lib/supabase/server'
import { rpc } from '@/lib/supabase/service'
import type { SessionMessage, UsageSession } from '@/lib/types'
import { LiveTranscript } from './LiveTranscript'
import { MockReport } from './MockReport'

export const metadata: Metadata = { title: 'Session' }

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const admin = await requireAdminPage()
  if (!can(admin, 'view_transcripts')) {
    return (
      <main className="page">
        <section className="card"><NoAccess what="transcripts and AI answers" /></section>
      </main>
    )
  }
  const supabase = await userClient()
  const { data: s } = await supabase.from('usage_sessions').select('*').eq('id', id).maybeSingle<UsageSession>()
  if (!s) notFound()
  const [{ data: candidate }, { data: messages }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email').eq('id', s.user_id).single(),
    supabase.from('session_messages').select('*').eq('usage_session_id', id).order('seq').limit(5000).returns<SessionMessage[]>()
  ])
  await rpc('log_transcript_view', { p_actor: admin.id, p_usage: id }).catch(() => undefined)
  const title = s.title || (s.kind === 'mock' ? 'Mock interview' : 'Live session')

  return (
    <main className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/candidates">Candidates</Link> <span aria-hidden="true">/</span>
        <Link href={`/candidates/${s.user_id}`}>{candidate?.full_name ?? 'Candidate'}</Link> <span aria-hidden="true">/</span>
        <span>{title}</span>
      </nav>
      <div className="page-head">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {title}
            {s.status === 'running' ? <span className="chip chip-red chip-live">Live</span> : <span className="chip chip-gray">Ended</span>}
          </h1>
          <p>
            {s.kind === 'mock' ? 'Mock interview' : 'Live session'} · {formatDateTime(s.started_at)} · {durationBetween(s.started_at, s.ended_at)} · {hours(s.minutes_charged)} h used
            {s.ended_by && s.ended_by !== 'user' ? ` · ended: ${s.ended_by === 'credits' ? 'out of hours' : s.ended_by}` : ''}
          </p>
        </div>
        <a className="btn" href={`/api/admin/sessions/${id}/transcript`} download>
          <Icon name="download" /> Download
        </a>
      </div>
      {s.kind === 'mock' && s.mock_report != null && <MockReport report={s.mock_report} score={s.mock_score} />}
      <LiveTranscript usageId={id} initial={messages ?? []} live={s.status === 'running'} />
    </main>
  )
}
