import 'server-only'
import { serverEnv } from './env'

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/** Emails a candidate their access code. Returns false when email isn't configured or sending failed. */
export async function sendAccessCodeEmail(to: string, name: string, code: string, hoursText: string): Promise<boolean> {
  const env = serverEnv()
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return false
  const html = `<p>Hi ${escapeHtml(name)},</p>
<p>You have been given access to Call Copilot with <strong>${escapeHtml(hoursText)}</strong>.</p>
<p>Open the Call Copilot desktop app and enter this access code:</p>
<p style="font-size:22px;font-weight:700;letter-spacing:2px;font-family:monospace">${escapeHtml(code)}</p>
<p>The code works once, on one computer, and expires in 7 days.</p>
<p>Note: your admins can see your session history, transcripts and AI answers.</p>`
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject: 'Your Call Copilot access code', html }),
      signal: AbortSignal.timeout(10_000)
    })
    if (!res.ok) console.error('[email] resend failed', res.status)
    return res.ok
  } catch (e) {
    console.error('[email] resend error', e instanceof Error ? e.message : e)
    return false
  }
}
