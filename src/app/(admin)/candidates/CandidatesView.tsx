'use client'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Icon } from '@/components/Icon'
import { Pager, usePagination } from '@/components/Pager'
import { CANDIDATE_STATES, candidateState, STATE_TONE, type CandidateOverview } from '@/lib/candidates'
import { hours, relativeDay } from '@/lib/format'
import { AddCandidateDialog } from './AddCandidateDialog'

export function CandidatesView({ rows, canAdd }: { rows: CandidateOverview[]; canAdd: boolean }) {
  const [query, setQuery] = useState('')
  const [state, setState] = useState('')
  const [adding, setAdding] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (state && candidateState(r) !== state) return false
      return !q || r.full_name.toLowerCase().includes(q) || r.email.includes(q)
    })
  }, [rows, query, state])
  const { pageItems, reset, pager } = usePagination(filtered)

  return (
    <>
      <section className="card">
        <div className="card-head">
          <label className="search">
            <Icon name="search" size={15} />
            <input aria-label="Search candidates" placeholder="Search name or email" value={query} onChange={(e) => (setQuery(e.target.value), reset())} />
          </label>
          <div className="actions">
            <select className="select" style={{ height: 36, width: 170 }} aria-label="Filter by status" value={state} onChange={(e) => (setState(e.target.value), reset())}>
              <option value="">All statuses</option>
              {CANDIDATE_STATES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {canAdd && (
              <button className="btn btn-primary" onClick={() => setAdding(true)}>
                <Icon name="plus" strokeWidth={2.4} />
                Add candidate
              </button>
            )}
          </div>
        </div>
        {filtered.length === 0 ? (
          <p className="empty">{rows.length === 0 ? 'No candidates yet. Add your first one.' : 'No candidates match.'}</p>
        ) : (
          <div className="table-wrap">
            <table className="table stack-sm">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Credits used</th>
                  <th>Status</th>
                  <th>Last active</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((r) => {
                  const s = candidateState(r)
                  const total = r.minutes_used + r.minutes_left
                  const pct = total ? Math.min(100, Math.round((r.minutes_used / total) * 100)) : 0
                  return (
                    <tr key={r.id}>
                      <td>
                        <div className="cell-2"><span>{r.full_name}</span><span>{r.email}</span></div>
                      </td>
                      <td data-label="Credits used">
                        <span className="num"><strong>{hours(r.minutes_used)}</strong> / {hours(total)} · {hours(r.minutes_left)} h left</span>
                        <div className="bar" aria-hidden="true"><i className={r.minutes_left <= 0 ? 'full' : ''} style={{ width: `${pct}%` }} /></div>
                      </td>
                      <td data-label="Status"><span className={`chip chip-${STATE_TONE[s]} ${s === 'Live' ? 'chip-live' : ''}`}>{s}</span></td>
                      <td className="muted" data-label="Last active">{r.is_live ? 'Now' : relativeDay(r.last_active_at)}</td>
                      <td className="row-open" style={{ textAlign: 'right' }}>
                        <Link className="btn" href={`/candidates/${r.id}`}>Manage</Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager {...pager} label="Candidates pages" />
      </section>
      {canAdd && <AddCandidateDialog open={adding} onClose={() => setAdding(false)} />}
    </>
  )
}
