'use client'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { browserClient } from '@/lib/supabase/browser'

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
      setError('Wrong email or password.')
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
