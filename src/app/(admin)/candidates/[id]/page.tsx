import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { candidateState, STATE_TONE, type CandidateOverview } from '@/lib/candidates'
import { formatDateTime, formatMinutes, hours } from '@/lib/format'
import { requireAdminPage } from '@/lib/auth/admin'
import { can } from '@/lib/permissions'
import { NoAccess } from '@/components/NoAccess'
import { userClient } from '@/lib/supabase/server'
import type { LedgerRow, UsageSession } from '@/lib/types'
import { CandidateActions } from './CandidateActions'
import { OwnKeysToggle } from './OwnKeysToggle'
import { CandidateSessionsTable, LedgerTable } from './CandidateTables'

export const metadata: Metadata = { title: 'Candidate' }

export default async function CandidatePage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await props.params
  const { tab } = await props.searchParams
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const admin = await requireAdminPage()
  const canSessions = can(admin, 'view_sessions')
  const canTranscripts = can(admin, 'view_transcripts')
  const supabase = await userClient()
  const { data: c } = await supabase.from('candidate_overview').select('*').eq('id', id).maybeSingle<CandidateOverview>()
  if (!c) notFound()

  const [{ data: creator }, { data: sessions }, { data: ledger }] = await Promise.all([
    c.created_by ? supabase.from('profiles').select('full_name').eq('id', c.created_by).maybeSingle() : Promise.resolve({ data: null }),
    canSessions
      ? supabase.from('usage_sessions').select('*').eq('user_id', id).order('started_at', { ascending: false }).limit(1000).returns<UsageSession[]>()
      : Promise.resolve({ data: [] as UsageSession[] }),
    tab === 'history'
      ? supabase.from('credit_ledger').select('*').eq('user_id', id).order('created_at', { ascending: false }).limit(1000).returns<LedgerRow[]>()
      : Promise.resolve({ data: [] as LedgerRow[] })
  ])
  const state = candidateState(c)

  return (
    <main className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/candidates">Candidates</Link> <span aria-hidden="true">/</span> <span>{c.full_name}</span>
      </nav>
      <div className="page-head">
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {c.full_name}
            <span className={`chip chip-${STATE_TONE[state]} ${state === 'Live' ? 'chip-live' : ''}`} style={{ fontSize: 12.5 }}>{state}</span>
          </h1>
          <p>{c.email}</p>
        </div>
        <CandidateActions
          candidateId={c.id}
          name={c.full_name}
          minutesLeft={c.minutes_left}
          revoked={c.status === 'revoked'}
          canCredits={can(admin, 'manage_credits')}
          canAccess={can(admin, 'manage_access')}
          email={c.email}
          canDelete={admin.role === 'super_admin'}
        />
      </div>

      <div className="grid-2">
        <section className="card card-body" aria-label="Hours and credits">
          <div className="credit-stats">
            <div>
              <span className="muted">Hours left</span>
              <div className="big-hours num">{formatMinutes(c.minutes_left)}</div>
            </div>
            <div>
              <span className="muted">Credits used</span>
              <div className="big-hours num">{hours(c.minutes_used)}</div>
            </div>
            <div>
              <span className="muted">Credits given</span>
              <div className="big-hours num">{hours(c.minutes_used + c.minutes_left)}</div>
            </div>
          </div>
          <div className="bar" style={{ width: '100%', marginTop: 14 }} aria-hidden="true">
            <i className={c.minutes_left <= 0 ? 'full' : ''} style={{ width: `${c.minutes_used + c.minutes_left ? Math.min(100, Math.round((c.minutes_used / (c.minutes_used + c.minutes_left)) * 100)) : 0}%` }} />
          </div>
          <p className="muted" style={{ margin: '8px 0 0', fontSize: 12.5 }}>1 credit = 1 hour. Usage is counted per minute.</p>
        </section>
        <section className="card card-body" aria-label="Details">
          <dl className="kv" style={{ margin: 0 }}>
            <dt>Computer</dt>
            <dd>{c.device_id ? <span className="mono">{c.device_id.slice(0, 12)}…</span> : 'Not linked'}</dd>
            <dt>Added by</dt>
            <dd>{creator?.full_name ?? '—'} · {formatDateTime(c.created_at)}</dd>
            <dt>Last active</dt>
            <dd>{c.is_live ? 'Now' : formatDateTime(c.last_active_at)}</dd>
          </dl>
        </section>
      </div>

      {/* Only admins allowed to change the switch see this block at all. */}
      {can(admin, 'manage_api_keys_switch') && <OwnKeysToggle candidateId={c.id} allowed={c.allow_own_keys} canEdit />}

      <section className="card">
        <nav className="tabs" aria-label="Candidate tabs">
          <Link className="tab" href={`/candidates/${id}`} aria-current={tab !== 'history' ? 'page' : undefined}>Sessions</Link>
          <Link className="tab" href={`/candidates/${id}?tab=history`} aria-current={tab === 'history' ? 'page' : undefined}>Hours history</Link>
        </nav>
        {tab === 'history' ? (
          <LedgerTable ledger={ledger ?? []} />
        ) : !canSessions ? (
          <NoAccess what="this candidate's sessions" />
        ) : (
          <CandidateSessionsTable sessions={sessions ?? []} canTranscripts={canTranscripts} />
        )}
      </section>
    </main>
  )
}
