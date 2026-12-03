import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon } from '@/components/Icon'
import { durationBetween, formatDateTime, hours } from '@/lib/format'
import { userClient } from '@/lib/supabase/server'
import type { UsageSession } from '@/lib/types'

export const metadata: Metadata = { title: 'Sessions' }

const ENDED_BY: Record<string, string> = { credits: 'Out of hours', admin: 'Ended by admin', timeout: 'App disconnected' }

/** All candidates' live sessions and mock interviews, newest first; live ones on top. */
export default async function SessionsPage(props: { searchParams: Promise<{ filter?: string }> }) {
  const { filter } = await props.searchParams
  const supabase = await userClient()
  let query = supabase.from('usage_sessions').select('*').order('started_at', { ascending: false }).limit(200)
  if (filter === 'live') query = query.eq('status', 'running')
  if (filter === 'mock' || filter === 'live-call') query = query.eq('kind', filter === 'mock' ? 'mock' : 'live')
  const [{ data: sessions }, { data: people }] = await Promise.all([
    query.returns<UsageSession[]>(),
    supabase.from('profiles').select('id, full_name, email').eq('role', 'candidate')
  ])
  const who = new Map((people ?? []).map((p) => [p.id as string, p as { full_name: string; email: string }]))
  const rows = [...(sessions ?? [])].sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running'))
  const liveCount = rows.filter((s) => s.status === 'running').length
  const tabs = [
    { key: undefined, label: 'All' },
    { key: 'live', label: `Live now${liveCount && filter !== 'live' ? ` (${liveCount})` : ''}` },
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
        {rows.length === 0 ? (
          <p className="empty">No sessions yet. They appear here when candidates start a call or mock interview in the desktop app.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Candidate</th><th>Session</th><th>Type</th><th>Started</th><th>Duration</th><th>Credits</th><th>Result</th><th><span className="sr-only">Open</span></th></tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const p = who.get(s.user_id)
                  return (
                    <tr key={s.id}>
                      <td>
                        <Link href={`/candidates/${s.user_id}`} className="cell-2" style={{ textDecoration: 'none', color: 'inherit' }}>
                          <span>{p?.full_name ?? 'Candidate'}</span>
                          <span>{p?.email ?? ''}</span>
                        </Link>
                      </td>
                      <td style={{ fontWeight: 550 }}>{s.title || (s.kind === 'mock' ? 'Mock interview' : 'Live session')}</td>
                      <td>{s.kind === 'mock' ? <span className="chip chip-purple plain">Mock</span> : <span className="chip chip-blue plain">Live call</span>}</td>
                      <td>{formatDateTime(s.started_at)}</td>
                      <td className="num">{durationBetween(s.started_at, s.ended_at)}</td>
                      <td className="num">{hours(s.minutes_charged)}</td>
                      <td>
                        {s.status === 'running' ? (
                          <span className="chip chip-red chip-live">Live</span>
                        ) : s.ended_by && ENDED_BY[s.ended_by] ? (
                          <span className="muted">{ENDED_BY[s.ended_by]}</span>
                        ) : s.kind === 'mock' ? (
                          s.mock_score != null ? `${s.mock_score}/100` : '—'
                        ) : (
                          `${s.answer_count} answers`
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <Link className={`btn ${s.status === 'running' ? 'btn-primary' : ''}`} href={`/sessions/${s.id}`}>
                          {s.status === 'running' ? <><Icon name="pulse" /> Watch live</> : 'View'}
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}
