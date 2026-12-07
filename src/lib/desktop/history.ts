import 'server-only'
import { serviceClient } from '../supabase/service'

/** Remembers which desktop record a metered session belongs to (best effort). */
export async function linkClientRef(userId: string, usageId: string, ref: string): Promise<void> {
  const { error } = await serviceClient().from('usage_sessions').update({ client_ref: ref }).eq('id', usageId).eq('user_id', userId)
  if (error) console.error('[usage] could not save client_ref:', error.message)
}

export const HISTORY_PAGE = 20
export const HISTORY_MAX_BYTES = 3_000_000
export const HISTORY_MAX_MESSAGES = 4000

export interface HistorySessionRow {
  id: string
  kind: 'live' | 'mock'
  title: string
  started_at: string
  ended_at: string
  minutes_charged: number
  answer_count: number
  mock_score: number | null
  mock_report: Record<string, unknown> | null
  client_ref: string | null
}
export interface HistoryMessageRow {
  usage_session_id: string
  seq: number
  type: 'transcript' | 'answer'
  speaker: string | null
  question: string | null
  text: string
  at: string
}

/** Joins sessions with their messages, keeping the response under the size cap (at least one session). */
export function buildHistoryPage(sessions: HistorySessionRow[], messages: HistoryMessageRow[], maxBytes = HISTORY_MAX_BYTES) {
  const bySession = new Map<string, HistoryMessageRow[]>()
  for (const m of messages) {
    const list = bySession.get(m.usage_session_id) ?? []
    list.push(m)
    bySession.set(m.usage_session_id, list)
  }
  const out = []
  let bytes = 0
  for (const s of sessions) {
    const msgs = (bySession.get(s.id) ?? [])
      .sort((a, b) => a.seq - b.seq)
      .slice(0, HISTORY_MAX_MESSAGES)
      .map((m) => ({ type: m.type, speaker: m.speaker, question: m.question, text: m.text, at: m.at }))
    const item = {
      id: s.id,
      kind: s.kind,
      title: s.title,
      startedAt: s.started_at,
      endedAt: s.ended_at,
      minutesCharged: s.minutes_charged,
      answerCount: s.answer_count,
      mockScore: s.mock_score,
      mockReport: s.mock_report,
      clientRef: s.client_ref,
      messages: msgs
    }
    const size = JSON.stringify(item).length
    if (out.length && bytes + size > maxBytes) break
    bytes += size
    out.push(item)
  }
  return out
}
