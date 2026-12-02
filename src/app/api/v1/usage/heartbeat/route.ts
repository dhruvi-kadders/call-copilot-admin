import { desktopRoute } from '@/lib/desktop/route'
import { usageIdSchema } from '@/lib/desktop/schemas'
import { json, parseJson } from '@/lib/http'
import { rpc } from '@/lib/supabase/service'

/** Every ~60 s while a session runs. Charges elapsed minutes and reports what's left. */
export const POST = desktopRoute(async (req, { userId }) => {
  const { usageId } = await parseJson(req, usageIdSchema)
  const rows = await rpc<{ status: 'running' | 'ended'; minutes_left: number; ended_by: string | null }[]>('heartbeat_usage', {
    p_user: userId,
    p_usage: usageId
  })
  const r = rows[0]!
  const warning = r.status === 'running' && r.minutes_left <= 10 ? (r.minutes_left <= 2 ? 'critical' : 'low') : null
  return json({ status: r.status, minutesLeft: r.minutes_left, endedBy: r.ended_by, warning })
})
