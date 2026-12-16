'use client'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Icon } from '@/components/Icon'
import { Pager, usePagination } from '@/components/Pager'
import { durationBetween, formatDateTime, hours } from '@/lib/format'
import type { UsageSession } from '@/lib/types'
import { SessionTitle } from '@/components/SessionTitle'

export type SessionRow = UsageSession & { candidateName: string; candidateEmail: string }

const ENDED_BY: Record<string, string> = { credits: 'Out of hours', admin: 'Ended by admin', timeout: 'App disconnected' }
/**
 * Search filters as you type: candidate name, email, role and company (the session title is
 * "Company · Role", or "Mock interview · Role · Company"). Several words narrow it down.
 * ⇅ toggles newest / oldest. Live sessions stay on top.
 */
export function SessionsTable({ rows, canTranscripts }: { rows: SessionRow[]; canTranscripts: boolean }) {
  const [query, setQuery] = useState('')
  const [newestFirst, setNewestFirst] = useState(true)

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return rows
      .filter((s) => {
        if (!words.length) return true
        const hay = `${s.candidateName} ${s.candidateEmail} ${s.title} ${s.kind === 'mock' ? 'mock interview' : 'live call'}`.toLowerCase()
        return words.every((w) => hay.includes(w))
      })
      .sort((a, b) => {
        const live = Number(b.status === 'running') - Number(a.status === 'running')
        if (live) return live
        const d = new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
        return newestFirst ? d : -d
      })
  }, [rows, query, newestFirst])

  const { pageItems: visible, reset, pager } = usePagination(shown)

  return (
    <>
      <div className="card-head">
        <div className="search search-desk" role="search">
          <Icon name="search" size={15} />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              reset()
            }}
            placeholder="Search by name, email, role or company"
            aria-label="Search sessions"
          />
          <button
            type="button"
            className="sort-toggle"
            title={newestFirst ? 'Newest first' : 'Oldest first'}
            aria-label={newestFirst ? 'Sorted newest first. Switch to oldest first' : 'Sorted oldest first. Switch to newest first'}
            onClick={() => {
              setNewestFirst(!newestFirst)
              reset()
            }}
          >
            <Icon name="sort" size={14} />
          </button>
        </div>
        <span className="muted" style={{ fontSize: 13 }} aria-live="polite">
          {shown.length} {shown.length === 1 ? 'session' : 'sessions'}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="empty">
          {rows.length === 0
            ? 'No sessions yet. They appear here when candidates start a call or mock interview in the desktop app.'
            : 'No matches. Try a different search or tab.'}
        </p>
      ) : (
        <>
        <div className="table-wrap">
          <table className="table sessions-table">
            <colgroup>
              <col style={{ width: '20%' }} />
              <col style={{ width: '23%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '7%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '11%' }} />
            </colgroup>
            <thead>
              <tr><th>Candidate</th><th>Session</th><th>Type</th><th>Started</th><th>Duration</th><th>Credits</th><th>Result</th><th><span className="sr-only">Open</span></th></tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/candidates/${s.user_id}`} className="cell-2" style={{ textDecoration: 'none', color: 'inherit' }}>
                      <span className="clip" title={s.candidateName}>{s.candidateName}</span>
                      <span className="clip" title={s.candidateEmail}>{s.candidateEmail}</span>
                    </Link>
                  </td>
                  <td className="session-title">
                    <SessionTitle title={s.title} kind={s.kind} />
                  </td>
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
      )}
    </>
  )
}
