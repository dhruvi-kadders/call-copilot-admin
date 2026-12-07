import { desktopRoute } from '@/lib/desktop/route'
import { endSchema } from '@/lib/desktop/schemas'
import { json, parseJson } from '@/lib/http'
import { rpc } from '@/lib/supabase/service'
import { linkClientRef } from '@/lib/desktop/history'

/** Ends a session (idempotent). Mock interviews can attach their score and report. */
export const POST = desktopRoute(async (req, { userId }) => {
  const b = await parseJson(req, endSchema, 512_000)
  const minutesLeft = await rpc<number>('end_usage', {
    p_user: userId,
    p_usage: b.usageId,
    p_answer_count: b.answerCount ?? null,
    p_mock_score: b.mockScore ?? null,
    p_mock_report: b.mockReport ?? null
  })
  if (b.ref) await linkClientRef(userId, b.usageId, b.ref)
  return json({ minutesLeft })
})
