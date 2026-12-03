import 'server-only'
import nodemailer, { type Transporter } from 'nodemailer'
import { serverEnv, type ServerEnv } from './env'

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export type EmailResult = { sent: true } | { sent: false; reason: string }

/** Emails a candidate their access code (first code and regenerated codes). */
export async function sendAccessCodeEmail(to: string, name: string, code: string, hoursText: string, isNew: boolean): Promise<EmailResult> {
  const env = serverEnv()
  if (!env.EMAIL_FROM || (!env.SMTP_HOST && !env.RESEND_API_KEY)) {
    return {
      sent: false,
      reason: 'Email is not set up yet: add EMAIL_FROM and the SMTP settings (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS) in Vercel, then redeploy.'
    }
  }
  const intro = isNew
    ? `You have been given access to Call Copilot with <strong>${escapeHtml(hoursText)}</strong>.`
    : 'Your admin created a new access code for you. Your previous code no longer works.'
  const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#18181b">
<p>Hi ${escapeHtml(name)},</p>
<p>${intro}</p>
<p>Open the Call Copilot desktop app and enter this access code:</p>
<p style="font-size:24px;font-weight:700;letter-spacing:3px;font-family:Consolas,monospace;background:#f4f4f5;padding:12px 16px;border-radius:10px;display:inline-block">${escapeHtml(code)}</p>
<p>The code works once, on one computer, and expires in 7 days.</p>
<p style="color:#52525b;font-size:13px">Your admins can see your session history, transcripts and AI answers.</p>
</div>`
  const text = `Hi ${name},\n\n${isNew ? `You have been given access to Call Copilot with ${hoursText}.` : 'Your admin created a new access code for you. Your previous code no longer works.'}\n\nAccess code: ${code}\n\nThe code works once, on one computer, and expires in 7 days.`
  const subject = isNew ? 'Your Call Copilot access code' : 'Your new Call Copilot access code'
  if (env.SMTP_HOST) return sendSmtp(env, to, subject, html, text)
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [to],
        subject,
        html,
        text
      }),
      signal: AbortSignal.timeout(10_000)
    })
    if (res.ok) return { sent: true }
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    console.error('[email] resend failed', res.status)
    return { sent: false, reason: `The email service refused it (${res.status}${body?.message ? `: ${body.message.slice(0, 160)}` : ''}).` }
  } catch (e) {
    console.error('[email] resend error', e instanceof Error ? e.message : e)
    return { sent: false, reason: 'Could not reach the email service.' }
  }
}

let transport: Transporter | undefined

async function sendSmtp(env: ServerEnv, to: string, subject: string, html: string, text: string): Promise<EmailResult> {
  const port = env.SMTP_PORT ?? 587
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000
  })
  try {
    await transport.sendMail({ from: env.EMAIL_FROM, to, subject, html, text })
    return { sent: true }
  } catch (e) {
    const err = e as { code?: string; responseCode?: number; response?: string }
    console.error('[email] smtp failed', err.code ?? '', err.responseCode ?? '')
    if (err.code === 'EAUTH') return { sent: false, reason: 'The SMTP server rejected the username or password (SMTP_USER / SMTP_PASS).' }
    if (err.code === 'ETIMEDOUT' || err.code === 'ECONNECTION' || err.code === 'ESOCKET' || err.code === 'EDNS') {
      return { sent: false, reason: `Could not connect to ${env.SMTP_HOST}:${port}. Check SMTP_HOST, SMTP_PORT and SMTP_SECURE.` }
    }
    return { sent: false, reason: `The SMTP server refused it${err.response ? `: ${String(err.response).slice(0, 160)}` : '.'}` }
  }
}
