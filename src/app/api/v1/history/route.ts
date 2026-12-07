import { desktopRoute } from '@/lib/desktop/route'
import { HISTORY_MAX_MESSAGES, HISTORY_PAGE, buildHistoryPage, type HistoryMessageRow, type HistorySessionRow } from '@/lib/desktop/history'
import { AppError } from '@/lib/errors'
import { json } from '@/lib/http'
import { serviceClient } from '@/lib/supabase/service'

/**
 * Every finished session of the signed-in candidate (the same ones admins see), with its
 * transcript, AI answers and mock-interview result. Ordered by end time; page with `after`
 * (the previous response's `cursor`) until `next` is null.
 */
export const GET = desktopRoute(async (req, { userId }) => {
  const after = new URL(req.url).searchParams.get('after')
  if (after && Number.isNaN(Date.parse(after))) throw new AppError('invalid_request', 400, 'after must be a time.')
  const db = serviceClient()
  let query = db
    .from('usage_sessions')
    .select('id, kind, title, started_at, ended_at, minutes_charged, answer_count, mock_score, mock_report, client_ref')
    .eq('user_id', userId)
    .not('ended_at', 'is', null)
    .order('ended_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(HISTORY_PAGE)
  // >= so sessions ending at the same instant aren't skipped; the desktop ignores ones it has seen.
  if (after) query = query.gte('ended_at', after)
  const { data: sessions, error } = await query
  if (error) {
    console.error('[history] sessions failed:', error.message)
    throw new AppError('internal', 500, 'Could not load your sessions.')
  }
  const rows = (sessions ?? []) as HistorySessionRow[]
  // Supabase returns at most 1000 rows per request, so read each session's messages in pages.
  const messages: HistoryMessageRow[] = []
  for (const s of rows) {
    for (let from = 0; from < HISTORY_MAX_MESSAGES; from += 1000) {
      const { data, error: mErr } = await db
        .from('session_messages')
        .select('usage_session_id, seq, type, speaker, question, text, at')
        .eq('usage_session_id', s.id)
        .order('seq', { ascending: true })
        .range(from, from + 999)
      if (mErr) {
        console.error('[history] messages failed:', mErr.message)
        throw new AppError('internal', 500, 'Could not load your sessions.')
      }
      messages.push(...((data ?? []) as HistoryMessageRow[]))
      if (!data || data.length < 1000) break
    }
  }
  const page = buildHistoryPage(rows, messages)
  const last = page.at(-1)
  const more = page.length < rows.length || rows.length === HISTORY_PAGE
  return json({ sessions: page, cursor: last?.endedAt ?? after, next: more && last ? last.endedAt : null })
})
