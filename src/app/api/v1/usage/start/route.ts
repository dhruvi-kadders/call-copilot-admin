import { desktopRoute } from '@/lib/desktop/route'
import { startSchema } from '@/lib/desktop/schemas'
import { json, parseJson } from '@/lib/http'
import { desktopSettings, getAppSettings } from '@/lib/settings'
import { rpc } from '@/lib/supabase/service'
import { linkClientRef } from '@/lib/desktop/history'

/** Starts a metered session (charges the first minute). */
export const POST = desktopRoute(async (req, { userId, deviceId }) => {
  const { kind, title, ref } = await parseJson(req, startSchema)
  const rows = await rpc<{ usage_id: string; minutes_left: number }[]>('start_usage', {
    p_user: userId,
    p_kind: kind,
    p_title: title,
    p_device_id: deviceId
  })
  const row = rows[0]!
  if (ref) await linkClientRef(userId, row.usage_id, ref)
  return json({ usageId: row.usage_id, minutesLeft: row.minutes_left, heartbeatSeconds: 60, settings: desktopSettings(await getAppSettings()) })
})

