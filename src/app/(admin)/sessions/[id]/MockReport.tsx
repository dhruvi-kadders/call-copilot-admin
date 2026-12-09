'use client'
// The mock-interview report, laid out like the desktop app's (InterviewReport.tsx).
// Interviews from the current desktop app upload the whole report (`full`); older ones only a summary.
import { useState } from 'react'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

const VERDICT_LABEL: Record<string, string> = {
  strong: 'Strong performance',
  good: 'Good performance',
  'needs-work': 'Needs more practice',
  insufficient: 'Not enough answers to score'
}
const CRITERIA = [
  ['relevance', 'Relevance'],
  ['depth', 'Depth'],
  ['clarity', 'Clarity'],
  ['structure', 'Structure'],
  ['technicalAccuracy', 'Accuracy']
] as const
const tone = (score: number): 'good' | 'ok' | 'low' => (score >= 70 ? 'good' : score >= 45 ? 'ok' : 'low')
const titleCase = (s: string): string => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
const fmtSec = (sec: number): string => {
  if (sec < 60) return `${Math.round(sec)}s`
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return s ? `${m}m ${s}s` : `${m}m`
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="mi-bar">
      <span>{label}</span>
      <div className="mi-track"><i className={tone(value)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
      <b>{Math.round(value)}</b>
    </div>
  )
}

function List({ items }: { items: string[] }) {
  return items.length ? (
    <ul className="mi-list">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
  ) : (
    <p className="muted" style={{ margin: 0, fontSize: 13 }}>—</p>
  )
}

function QuestionCard({ n, turn, ev }: { n: number; turn: Json; ev: Json | undefined }) {
  const [open, setOpen] = useState(false)
  const score = ev ? num(ev.score) : null
  const criteria = ev && isObj(ev.criteria) ? ev.criteria : null
  const skipped = turn.answerMode === 'skipped'
  return (
    <div className={`mi-q ${open ? 'open' : ''}`}>
      <button type="button" className="mi-q-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`mi-score-badge ${score === null ? 'none' : tone(score * 10)}`}>{score ?? '—'}</span>
        <span className="mi-q-title">
          <span className="muted" style={{ fontSize: 12.5 }}>
            Q{n}
            {turn.kind === 'follow_up' ? ' · follow-up' : ''}
            {typeof turn.category === 'string' ? ` · ${titleCase(turn.category)}` : ''}
          </span>
          <strong>{String(turn.question ?? '')}</strong>
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={open ? 'rot' : ''} aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="mi-q-body">
          <div className="mi-label">Answer</div>
          <p className={`mi-pre ${skipped ? 'muted' : ''}`}>{skipped ? 'Skipped' : String(turn.answer || 'No answer')}</p>
          {ev && !ev.fallback && (
            <>
              {criteria && (
                <div className="mi-criteria">
                  {CRITERIA.map(([k, label]) => (
                    <span key={k} className="mi-chip">{label} <b>{num(criteria[k])}</b></span>
                  ))}
                </div>
              )}
              <div className="grid-2">
                <div><div className="mi-label">Strengths</div><List items={strings(ev.strengths)} /></div>
                <div><div className="mi-label">Improve</div><List items={strings(ev.improvements)} /></div>
              </div>
            </>
          )}
          {ev?.fallback === true && <List items={strings(ev.improvements)} />}
          {typeof ev?.idealAnswer === 'string' && ev.idealAnswer && (
            <>
              <div className="mi-label">A stronger answer</div>
              <p className="mi-ideal mi-pre">{ev.idealAnswer}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function MockReport({ report, score }: { report: unknown; score: number | null }) {
  const r = isObj(report) ? report : {}
  const full = isObj(r.full) && isObj(r.full.report) ? r.full : null
  const rep: Json = full ? (full.report as Json) : r
  const overall = full ? num(rep.overallScore) : score
  const verdict = typeof rep.verdict === 'string' ? rep.verdict : ''
  const summary = typeof rep.summary === 'string' ? rep.summary : ''
  const stats = isObj(rep.stats) ? rep.stats : null
  const criteria = isObj(rep.criteriaScores) ? rep.criteriaScores : null
  // Full report: [{category, score, count}]; summary only: {category: score}.
  const categories: { category: string; score: number; count: number | null }[] = Array.isArray(rep.categoryScores)
    ? rep.categoryScores.filter(isObj).map((c) => ({ category: String(c.category), score: num(c.score), count: num(c.count) }))
    : isObj(rep.categoryScores)
      ? Object.entries(rep.categoryScores).filter((e): e is [string, number] => typeof e[1] === 'number').map(([category, s]) => ({ category, score: s, count: null }))
      : []
  const evals = new Map((Array.isArray(rep.evaluations) ? rep.evaluations.filter(isObj) : []).map((e) => [String(e.turnId), e]))
  const turns = full && Array.isArray(full.turns) ? full.turns.filter(isObj).filter((t) => t.kind !== 'closing') : []

  const cfg = full && isObj(full.config) ? full.config : null
  const meta = cfg
    ? [cfg.role, cfg.company, cfg.type, cfg.difficulty, cfg.experience].filter((x): x is string => typeof x === 'string' && !!x).map((x, i) => (i < 2 ? x : titleCase(x)))
    : []

  return (
    <section className="mi-report" aria-label="Mock interview report">
      <div className="mi-report-head">
        <h2>Interview report</h2>
        {meta.length > 0 && <p className="muted">{meta.join(' · ')}</p>}
      </div>
      <div className="mi-card mi-hero">
        {overall != null && (
          <div className={`mi-ring ${tone(overall)}`} style={{ ['--p' as string]: `${overall}` }}>
            <b>{overall}</b>
            <span>/100</span>
          </div>
        )}
        <div>
          <h2>{VERDICT_LABEL[verdict] ?? 'Interview report'}</h2>
          {summary && <p>{summary}</p>}
        </div>
      </div>

      {stats && (
        <div className="mi-stats">
          <div className="mi-stat"><span className="muted">Answered</span><b>{num(stats.answered)}/{num(stats.questions)}</b></div>
          {full && typeof full.elapsedSec === 'number' && <div className="mi-stat"><span className="muted">Interview time</span><b>{fmtSec(full.elapsedSec)}</b></div>}
          <div className="mi-stat"><span className="muted">Avg answer</span><b>{fmtSec(num(stats.avgAnswerSec))}</b></div>
          <div className="mi-stat" title="Words per minute while answering by voice"><span className="muted">Pace</span><b>{num(stats.wordsPerMinute) ? `${num(stats.wordsPerMinute)} wpm` : '—'}</b></div>
          <div className="mi-stat" title="um, uh, you know, basically… in spoken answers"><span className="muted">Filler words</span><b>{num(stats.fillerWords)}</b></div>
        </div>
      )}

      <div className="grid-2 mi-grid">
        <div className="mi-card">
          <div className="mi-label">Category scores</div>
          {categories.length ? categories.map((c) => <Bar key={c.category} label={`${titleCase(c.category)}${c.count ? ` (${c.count})` : ''}`} value={c.score} />) : <p className="muted" style={{ margin: 0 }}>—</p>}
        </div>
        <div className="mi-card">
          <div className="mi-label">Skills</div>
          {criteria ? (
            CRITERIA.map(([k, label]) => <Bar key={k} label={label} value={num(criteria[k])} />)
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Not saved for this interview. It was taken on an older version of the desktop app.</p>
          )}
        </div>
      </div>

      <div className="grid-2 mi-grid">
        <div className="mi-card"><div className="mi-label">Strengths</div><List items={strings(rep.strengths)} /></div>
        <div className="mi-card"><div className="mi-label">Focus areas</div><List items={strings(rep.improvements)} /></div>
      </div>

      {full && (
        <div className="mi-card"><div className="mi-label">Next steps</div><List items={strings(rep.nextSteps)} /></div>
      )}

      {turns.length > 0 && (
        <>
          <div className="mi-label" style={{ marginTop: 6 }}>Question by question</div>
          {turns.map((t, i) => <QuestionCard key={String(t.id ?? i)} n={i + 1} turn={t} ev={evals.get(String(t.id))} />)}
        </>
      )}
    </section>
  )
}
