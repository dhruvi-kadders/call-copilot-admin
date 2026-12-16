'use client'
import Link from 'next/link'
import { Icon } from '@/components/Icon'
import { SessionTitle } from '@/components/SessionTitle'
import { Pager, usePagination } from '@/components/Pager'
import { durationBetween, formatDateTime, formatMinutes, hours } from '@/lib/format'
import type { LedgerRow, UsageSession } from '@/lib/types'

const LEDGER_LABEL: Record<LedgerRow['kind'], string> = { grant: 'Hours added', usage: 'Used', refund: 'Refund', correction: 'Hours removed' }

/** One candidate's sessions, 25 per page. */
export function CandidateSessionsTable({ sessions, canTranscripts }: { sessions: UsageSession[]; canTranscripts: boolean }) {
  const { pageItems, pager } = usePagination(sessions)
  if (!sessions.length) return <p className="empty">No sessions yet.</p>
  return (
    <>
      <div className="table-wrap">
        <table className="table sessions-table candidate-sessions stack-sm">
          <colgroup>
            <col style={{ width: '27%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '15%' }} />
          </colgroup>
          <thead>
            <tr><th>Session</th><th>Type</th><th>Started</th><th className="col-duration">Duration</th><th>Hours</th><th>Result</th><th><span className="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            {pageItems.map((s) => (
              <tr key={s.id}>
                <td className="session-title">
                  <SessionTitle title={s.title} kind={s.kind} />
                </td>
                <td data-label="Type">{s.kind === 'mock' ? <span className="chip chip-purple plain">Mock</span> : <span className="chip chip-blue plain">Live</span>}</td>
                <td data-label="Started">{formatDateTime(s.started_at)}</td>
                <td className="num col-duration" data-label="Duration">{durationBetween(s.started_at, s.ended_at)}</td>
                <td className="num" data-label="Hours">{hours(s.minutes_charged)}</td>
                <td data-label="Result">
                  {s.status === 'running' ? (
                    <span className="chip chip-red chip-live">Live</span>
                  ) : s.kind === 'mock' ? (
                    s.mock_score != null ? `${s.mock_score}/100` : '—'
                  ) : (
                    `${s.answer_count} ${s.answer_count === 1 ? 'answer' : 'answers'}`
                  )}
                </td>
                <td className="row-open">
                  {canTranscripts && (
                    <Link className={`btn btn-sm ${s.status === 'running' ? 'btn-primary' : ''}`} href={`/sessions/${s.id}`}>
                      {s.status === 'running' ? <><Icon name="pulse" /> Watch live</> : 'View'}
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...pager} label="Sessions pages" />
    </>
  )
}

/** Hours added, used and removed, 25 per page. */
export function LedgerTable({ ledger }: { ledger: LedgerRow[] }) {
  const { pageItems, pager } = usePagination(ledger)
  if (!ledger.length) return <p className="empty">No hours history yet.</p>
  return (
    <>
      <div className="table-wrap">
        <table className="table stack-sm">
          <thead><tr><th>When</th><th>Change</th><th>Hours</th><th>Note</th></tr></thead>
          <tbody>
            {pageItems.map((l) => (
              <tr key={l.id}>
                <td data-label="When">{formatDateTime(l.created_at)}</td>
                <td data-label="Change">{LEDGER_LABEL[l.kind]}</td>
                <td className="num" data-label="Hours" style={{ color: l.delta_minutes < 0 ? 'var(--danger)' : 'var(--accent-strong)', fontWeight: 600 }}>
                  {l.delta_minutes > 0 ? '+' : ''}{formatMinutes(l.delta_minutes)}
                </td>
                <td className="muted" data-label="Note">{l.note ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...pager} label="Hours history pages" />
    </>
  )
}
