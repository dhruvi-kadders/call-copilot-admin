import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = { title: 'Continue' }

const EMAIL_LINK_TYPES = ['invite', 'recovery', 'magiclink', 'email', 'signup', 'email_change'] as const

function safeNext(value: unknown, type: string): string {
  const fallback = type === 'invite' || type === 'recovery' ? '/auth/set-password' : '/candidates'
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : fallback
}

/**
 * Landing page for Supabase email links (invite, password reset).
 *
 * The one-time token is NOT used on page load. Outlook / Microsoft Defender
 * "Safe Links" and other scanners open every link in an email before the
 * person does; if opening the link used the token, the person would get an
 * "expired link" error. Scanners don't press buttons, so the token is only
 * used when the person clicks Continue (POST /auth/confirm/verify).
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const tokenHash = typeof sp.token_hash === 'string' ? sp.token_hash : ''
  const type = typeof sp.type === 'string' ? sp.type : ''
  if (!tokenHash || !(EMAIL_LINK_TYPES as readonly string[]).includes(type)) redirect('/login?error=link')
  const next = safeNext(sp.next, type)

  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div>
          <h1>{type === 'invite' ? 'Accept your invite' : type === 'recovery' ? 'Reset your password' : 'Continue'}</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            {type === 'invite' ? 'Continue to choose your password for Call Copilot Admin.' : 'Continue to choose a new password.'}
          </p>
        </div>
        <form action="/auth/confirm/verify" method="post">
          <input type="hidden" name="token_hash" value={tokenHash} />
          <input type="hidden" name="type" value={type} />
          <input type="hidden" name="next" value={next} />
          <button className="btn btn-primary btn-lg" style={{ width: '100%' }}>Continue</button>
        </form>
      </div>
    </main>
  )
}
