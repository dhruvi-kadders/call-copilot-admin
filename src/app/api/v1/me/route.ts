import { desktopRoute } from '@/lib/desktop/route'
import { json } from '@/lib/http'
import { desktopSettings, getAppSettings } from '@/lib/settings'
import { serviceClient } from '@/lib/supabase/service'
import { realtimeConfig } from '@/lib/desktop/realtime'

/** Who am I, hours left, any running session, and current defaults. */
export const GET = desktopRoute(async (_req, { userId }) => {
  const db = serviceClient()
  const [{ data: profile }, { data: balance }, { data: running }, settings] = await Promise.all([
    db.from('profiles').select('id, full_name, email, allow_own_keys').eq('id', userId).single(),
    db.from('candidate_overview').select('minutes_left, minutes_used').eq('id', userId).single(),
    db.from('usage_sessions').select('id, kind, title, started_at').eq('user_id', userId).eq('status', 'running').maybeSingle(),
    getAppSettings()
  ])
  return json({
    user: { id: userId, name: profile?.full_name ?? '', email: profile?.email ?? '' },
    allowOwnKeys: profile?.allow_own_keys === true,
    minutesLeft: balance?.minutes_left ?? 0,
    minutesUsed: balance?.minutes_used ?? 0,
    runningSession: running ? { usageId: running.id, kind: running.kind, title: running.title, startedAt: running.started_at } : null,
    settings: desktopSettings(settings),
    // Lets the app hear "your account changed" right away (see lib/desktop/realtime.ts).
    realtime: realtimeConfig(userId)
  })
})
