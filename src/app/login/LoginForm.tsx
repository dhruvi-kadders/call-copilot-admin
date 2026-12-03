'use client'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { browserClient } from '@/lib/supabase/browser'

/** Turns Supabase sign-in errors into a specific message instead of a generic one. */
function signInMessage(err: { code?: string; status?: number; message: string }): string {
  switch (err.code) {
    case 'invalid_credentials':
      return 'Wrong email or password.'
    case 'email_not_confirmed':
      return 'This email is not confirmed yet. Use the invite link, or ask a super admin to confirm it in Supabase.'
    case 'user_banned':
      return 'This account has been removed. Ask a super admin to invite you again.'
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Too many attempts. Wait a minute and try again.'
  }
  if (!err.status || err.status >= 500) return 'Could not reach the sign-in service. Check your connection and the Supabase settings.'
  if (err.status === 401 || err.status === 403) return 'The site is not configured correctly (Supabase key). Ask the developer to check NEXT_PUBLIC_SUPABASE_ANON_KEY.'
  return 'Sign-in failed: ' + err.message
}

export function LoginForm() {
  const router = useRouter()
  const [mode, setMode] = useState<'password' | 'reset'>('password')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    setBusy(true)
    setError(null)
    setNotice(null)
    const supabase = browserClient()
    if (mode === 'reset') {
      const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/confirm?next=/auth/set-password`
      })
      setBusy(false)
      if (err) setError('Could not send the email. Try again in a minute.')
      else setNotice('If that email belongs to an admin, a reset link is on its way.')
      return
    }
    const { error: err } = await supabase.auth.signInWithPassword({ email, password: String(form.get('password') ?? '') })
    if (err) {
      setBusy(false)
      setError(signInMessage(err))
      return
    }
    router.replace('/candidates')
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <label className="field">
        <span>Email</span>
        <input className="input" name="email" type="email" autoComplete="email" required />
      </label>
      {mode === 'password' && (
        <label className="field">
          <span>Password</span>
          <input className="input" name="password" type="password" autoComplete="current-password" required minLength={8} />
        </label>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-ok" role="status">{notice}</p>}
      <button className="btn btn-primary btn-lg" disabled={busy}>
        {busy ? 'Please wait…' : mode === 'password' ? 'Sign in' : 'Send reset link'}
      </button>
      <button type="button" className="btn btn-ghost" onClick={() => setMode(mode === 'password' ? 'reset' : 'password')}>
        {mode === 'password' ? 'Forgot password?' : 'Back to sign in'}
      </button>
    </form>
  )
}
