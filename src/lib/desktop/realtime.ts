import 'server-only'
import { createHmac } from 'node:crypto'
import { serverEnv } from '../env'

// "Your account changed" signals to the desktop app, over Supabase Realtime (Broadcast).
//
// Each candidate has their own channel whose name is derived from a server secret, so it
// can't be guessed from their id. A signal carries no data: the app just re-checks its
// account through the API (/api/v1/me), which decides what changed (signed out, hours,
// API keys switch). Someone who learned a channel name could at most make that app
// re-check its account.

export const ACCOUNT_EVENT = 'account'

/** The candidate's private-by-obscurity channel name (stable, 40 hex characters). */
export function candidateChannel(userId: string, secret = serverEnv().APP_JWT_SECRET): string {
  return 'acct-' + createHmac('sha256', secret).update(`realtime:${userId}`).digest('hex').slice(0, 40)
}

/** What the desktop needs to listen: the project's public URL and key, and its channel. */
export function realtimeConfig(userId: string) {
  const env = serverEnv()
  return { url: env.NEXT_PUBLIC_SUPABASE_URL, key: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, channel: candidateChannel(userId), event: ACCOUNT_EVENT }
}

/**
 * Tells the candidate's open desktop app to re-check its account now. Best effort: if it
 * fails, the app still picks the change up at its next regular check (within 10 minutes).
 */
export async function notifyCandidate(userId: string, reason: string): Promise<void> {
  try {
    const env = serverEnv()
    const key = env.SUPABASE_SERVICE_ROLE_KEY
    const channel = candidateChannel(userId)
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, '')}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: key,
        // Legacy keys are JWTs and go here too; the newer sb_secret_ keys are not JWTs and must not.
        ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {})
      },
      body: JSON.stringify({
        messages: [{ topic: channel, event: ACCOUNT_EVENT, payload: { reason, at: Date.now() }, private: false }]
      }),
      signal: AbortSignal.timeout(5000)
    })
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300)
      console.error(`[realtime] notify failed (${res.status}) for ${reason}: ${detail}`)
    } else {
      console.log(`[realtime] notified ${channel.slice(0, 13)}… (${reason})`)
    }
  } catch (err) {
    console.error('[realtime] notify failed:', err instanceof Error ? err.message : err)
  }
}
