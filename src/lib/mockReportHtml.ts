// The printable mock-interview report: the same HTML the desktop app turns into its PDF
// (call-copilot: src/main/mock-interview/utils/reportHtml.ts), built from what the desktop
// uploaded. Interviews from older desktop versions only uploaded a summary, so their
// report leaves out skills and per-question feedback.
import type { SessionMessage, UsageSession } from './types'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const CRITERIA = ['relevance', 'depth', 'clarity', 'structure', 'technicalAccuracy'] as const
const CRITERION_LABEL: Record<(typeof CRITERIA)[number], string> = {
  relevance: 'Relevance',
  depth: 'Depth',
  clarity: 'Clarity',
  structure: 'Structure',
  technicalAccuracy: 'Accuracy'
}
const VERDICT_LABEL: Record<string, string> = { strong: 'Strong', good: 'Good', 'needs-work': 'Needs work', insufficient: 'Not enough data' }

const fmtSec = (sec: number): string => `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s`
const title = (s: string): string => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
/** Shown in the viewer's own time zone (filled in by the page's script), like the desktop. */
const when = (ms: number): string => `<time data-ts="${ms}">${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC</time>`

const bar = (label: string, value: number): string =>
  `<div class="bar"><span>${escapeHtml(label)}</span><div class="track"><i style="width:${Math.max(0, Math.min(100, value))}%"></i></div><b>${Math.round(value)}</b></div>`

const list = (items: string[]): string => (items.length ? `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>` : '<p class="muted">—</p>')

interface Turn { id: string; kind: string; category: string; question: string; answer: string; answerMode: string | null }
interface Model {
  config: { role: string; company: string; type: string; difficulty: string; experience: string }
  createdAt: number
  elapsedSec: number
  partial: boolean
  turns: Turn[]
  report: Json
}

/** Rebuilds what the desktop report needs from the stored session. Null when there is no report. */
export function reportModel(s: UsageSession, messages: SessionMessage[]): Model | null {
  const stored = isObj(s.mock_report) ? s.mock_report : null
  if (!stored) return null
  const createdAt = new Date(s.started_at).getTime()
  const fallbackSec = Math.max(0, Math.round(((s.ended_at ? new Date(s.ended_at).getTime() : Date.now()) - createdAt) / 1000))
  const [, role = 'Mock interview', company = ''] = (s.title || '').split(' · ')
  const full = isObj(stored.full) && isObj(stored.full.report) ? stored.full : null

  if (full) {
    const cfg = isObj(full.config) ? full.config : {}
    return {
      config: {
        role: str(cfg.role) || role,
        company: str(cfg.company) || company,
        type: str(cfg.type) || 'mixed',
        difficulty: str(cfg.difficulty) || 'medium',
        experience: str(cfg.experience) || 'mid'
      },
      createdAt,
      elapsedSec: num(full.elapsedSec) || fallbackSec,
      partial: false,
      turns: (Array.isArray(full.turns) ? full.turns.filter(isObj) : []).map((t, i) => ({
        id: str(t.id) || `t${i + 1}`,
        kind: str(t.kind) || 'question',
        category: str(t.category) || 'behavioral',
        question: str(t.question),
        answer: str(t.answer),
        answerMode: typeof t.answerMode === 'string' ? t.answerMode : null
      })),
      report: full.report as Json
    }
  }

  // Summary only: questions and answers come from the transcript.
  const turns: Turn[] = []
  for (const m of messages) {
    if (m.type !== 'transcript') continue
    if (m.speaker === 'you') {
      const last = turns.at(-1)
      if (last && !last.answer) last.answer = m.text
    } else {
      turns.push({ id: `t${turns.length + 1}`, kind: 'question', category: '', question: m.text, answer: '', answerMode: null })
    }
  }
  const answered = turns.filter((t) => t.answer.trim()).length
  const cats = isObj(stored.categoryScores) ? stored.categoryScores : {}
  return {
    config: { role, company, type: '', difficulty: '', experience: '' },
    createdAt,
    elapsedSec: fallbackSec,
    partial: true,
    turns,
    report: {
      overallScore: s.mock_score ?? 0,
      verdict: str(stored.verdict) || 'good',
      summary: str(stored.summary),
      categoryScores: Object.entries(cats).filter(([, v]) => typeof v === 'number').map(([category, score]) => ({ category, score, count: 1 })),
      evaluations: [],
      strengths: strings(stored.strengths),
      improvements: strings(stored.improvements),
      nextSteps: [],
      stats: { questions: turns.length, answered, avgAnswerSec: null, wordsPerMinute: null, fillerWords: null },
      generatedAt: s.ended_at ? new Date(s.ended_at).getTime() : createdAt
    }
  }
}

/** "Mock-Interview-AI-engineer-2026-12-08", the desktop's PDF name without ".pdf". */
export function reportFileName(m: Model): string {
  const role = (m.config.role || 'interview').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40)
  const d = new Date(m.createdAt)
  const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
  return `Mock-Interview-${role || 'Report'}-${date}`
}

/** The desktop's report HTML. `extraHead` / `extraBody` add the print button and script. */
export function buildReportHtml(m: Model, candidate: string, extra: { head?: string; body?: string } = {}): string {
  const r = m.report
  const c = m.config
  const stats = isObj(r.stats) ? r.stats : {}
  const criteria = isObj(r.criteriaScores) ? r.criteriaScores : {}
  const categories = Array.isArray(r.categoryScores) ? r.categoryScores.filter(isObj) : []
  const evals = new Map((Array.isArray(r.evaluations) ? r.evaluations.filter(isObj) : []).map((e) => [str(e.turnId), e]))
  const questions = m.turns
    .filter((t) => t.kind !== 'closing')
    .map((t, i) => {
      const e = evals.get(t.id)
      const cat = t.category ? ` · ${escapeHtml(title(t.category))}` : ''
      return `<section class="q">
  <h3>Q${i + 1}${t.kind === 'follow_up' ? ' · follow-up' : ''}${cat} <span class="score">${e ? `${num(e.score)}/10` : '—'}</span></h3>
  <p class="question">${escapeHtml(t.question)}</p>
  <h4>Your answer</h4>
  <p class="answer">${t.answerMode === 'skipped' ? '<em>Skipped</em>' : escapeHtml(t.answer) || '<em>No answer</em>'}</p>
  ${e && !e.fallback ? `<div class="cols"><div><h4>Strengths</h4>${list(strings(e.strengths))}</div><div><h4>Improve</h4>${list(strings(e.improvements))}</div></div>` : e ? `<h4>Notes</h4>${list(strings(e.improvements))}` : ''}
  ${str(e?.idealAnswer) ? `<h4>Stronger answer</h4><p class="ideal">${escapeHtml(str(e!.idealAnswer))}</p>` : ''}
</section>`
    })
    .join('\n')
  const meta = [c.type, c.difficulty, c.experience].filter(Boolean).map((x) => escapeHtml(title(x)))
  const wpm = num(stats.wordsPerMinute)

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(reportFileName(m))}</title>
<style>
  * { box-sizing: border-box; }
  body { font: 12px/1.5 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #18181b; margin: 0; }
  h1 { font-size: 20px; margin: 0 0 2px; } h2 { font-size: 14px; margin: 22px 0 8px; } h3 { font-size: 13px; margin: 0 0 6px; display: flex; justify-content: space-between; }
  h4 { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #71717a; margin: 10px 0 4px; }
  .muted { color: #71717a; } ul { margin: 0; padding-left: 18px; } p { margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #e4e4e7; padding-bottom: 12px; }
  .overall { text-align: right; } .overall b { font-size: 30px; color: #1ea34a; display: block; line-height: 1; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .bar { display: grid; grid-template-columns: 110px 1fr 28px; gap: 8px; align-items: center; margin: 4px 0; }
  .track { height: 7px; background: #f1f1ef; border-radius: 4px; overflow: hidden; } .track i { display: block; height: 100%; background: #1ea34a; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .stat { border: 1px solid #e4e4e7; border-radius: 8px; padding: 8px; } .stat b { display: block; font-size: 15px; }
  .q { border: 1px solid #e4e4e7; border-radius: 10px; padding: 12px; margin: 10px 0; page-break-inside: avoid; }
  .q .score { color: #1ea34a; } .question { font-weight: 600; } .answer, .ideal { white-space: pre-wrap; }
  .ideal { background: #f6fbf7; border-left: 3px solid #1ea34a; padding: 6px 8px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4; margin: 12.7mm; }
</style>${extra.head ?? ''}</head><body>
<div class="head">
  <div>
    <h1>Mock interview report</h1>
    <p>${escapeHtml(candidate)} · ${escapeHtml(c.role)}${c.company ? ` · ${escapeHtml(c.company)}` : ''}</p>
    <p class="muted">${meta.length ? `${meta.join(' · ')} · ` : ''}${when(m.createdAt)} · ${fmtSec(m.elapsedSec)}</p>
  </div>
  <div class="overall"><b>${num(r.overallScore)}</b><span>/100 · ${VERDICT_LABEL[str(r.verdict)] ?? ''}</span></div>
</div>
<h2>Summary</h2><p>${escapeHtml(str(r.summary))}</p>
<div class="grid">
  <div><h2>Category scores</h2>${categories.map((s) => bar(`${title(str(s.category))} (${num(s.count)})`, num(s.score))).join('') || '<p class="muted">—</p>'}</div>
  <div><h2>Skills</h2>${m.partial ? '<p class="muted">Not saved for this interview.</p>' : CRITERIA.map((k) => bar(CRITERION_LABEL[k], num(criteria[k]))).join('')}</div>
</div>
<h2>Delivery</h2>
<div class="stats">
  <div class="stat"><span class="muted">Answered</span><b>${num(stats.answered)}/${num(stats.questions)}</b></div>
  <div class="stat"><span class="muted">Avg answer</span><b>${m.partial ? '—' : fmtSec(num(stats.avgAnswerSec))}</b></div>
  <div class="stat"><span class="muted">Pace</span><b>${wpm ? `${wpm} wpm` : '—'}</b></div>
  <div class="stat"><span class="muted">Filler words</span><b>${m.partial ? '—' : num(stats.fillerWords)}</b></div>
</div>
<div class="grid">
  <div><h2>Strengths</h2>${list(strings(r.strengths))}</div>
  <div><h2>Focus areas</h2>${list(strings(r.improvements))}</div>
</div>
${m.partial ? '' : `<h2>Next steps</h2>${list(strings(r.nextSteps))}`}
<h2>Question by question</h2>
${questions || '<p class="muted">—</p>'}
<p class="muted" style="margin-top:16px">Generated ${when(num(r.generatedAt) || m.createdAt)} · AI feedback for practice; scores are an estimate.</p>
${extra.body ?? ''}
</body></html>`
}
