/** Renders the mock-interview report the desktop app uploads (shape is loose by design). */
export function MockReport({ report, score }: { report: unknown; score: number | null }) {
  const r = (report && typeof report === 'object' ? report : {}) as Record<string, unknown>
  const summary = typeof r.summary === 'string' ? r.summary : null
  const strengths = Array.isArray(r.strengths) ? r.strengths.filter((x): x is string => typeof x === 'string') : []
  const improvements = Array.isArray(r.improvements) ? r.improvements.filter((x): x is string => typeof x === 'string') : []
  const categories =
    r.categoryScores && typeof r.categoryScores === 'object'
      ? Object.entries(r.categoryScores as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number')
      : []
  return (
    <section className="card" aria-label="Mock interview report">
      <div className="card-head"><h2>Report</h2>{score != null && <strong className="num" style={{ fontSize: 20 }}>{score}/100</strong>}</div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {summary && <p style={{ margin: 0 }}>{summary}</p>}
        {categories.length > 0 && (
          <div className="actions">
            {categories.map(([k, v]) => <span key={k} className="chip chip-gray plain">{k}: {v}</span>)}
          </div>
        )}
        <div className="grid-2">
          {strengths.length > 0 && <div><strong>Strengths</strong><ul>{strengths.map((s) => <li key={s}>{s}</li>)}</ul></div>}
          {improvements.length > 0 && <div><strong>To improve</strong><ul>{improvements.map((s) => <li key={s}>{s}</li>)}</ul></div>}
        </div>
      </div>
    </section>
  )
}
