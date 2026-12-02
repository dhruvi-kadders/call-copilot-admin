'use client'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { browserClient } from '@/lib/supabase/browser'

export function SetPasswordForm() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const password = String(f.get('password') ?? '')
    if (password.length < 10) return setError('Use at least 10 characters.')
    if (password !== String(f.get('confirm') ?? '')) return setError('Passwords do not match.')
    setBusy(true)
    const { error: err } = await browserClient().auth.updateUser({ password })
    setBusy(false)
    if (err) return setError(err.message)
    router.replace('/candidates')
    router.refresh()
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <label className="field">
        <span>New password</span>
        <input className="input" name="password" type="password" autoComplete="new-password" required minLength={10} />
      </label>
      <label className="field">
        <span>Confirm password</span>
        <input className="input" name="confirm" type="password" autoComplete="new-password" required minLength={10} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
    </form>
  )
}
