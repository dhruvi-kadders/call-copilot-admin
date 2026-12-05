'use client'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { setOwnKeys } from '../actions'

/** Per-candidate switch for the API keys section in the desktop app. */
export function OwnKeysToggle({ candidateId, allowed, canEdit }: { candidateId: string; allowed: boolean; canEdit: boolean }) {
  const router = useRouter()
  const [on, setOn] = useState(allowed)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function toggle() {
    const next = !on
    setOn(next)
    setError(null)
    start(async () => {
      const r = await setOwnKeys({ candidateId, allow: next })
      if (!r.ok) {
        setOn(!next)
        setError(r.error)
        return
      }
      router.refresh()
    })
  }

  return (
    <section className="card card-body" aria-label="Desktop app" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
        <div>
          <strong id="own-keys-label">Show API keys in the desktop app</strong>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            {on
              ? 'The candidate can see and edit their own Anthropic and Deepgram keys in Settings.'
              : "Hidden. The candidate uses your organisation's keys and never sees them."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="own-keys-label"
          className={`switch ${on ? 'on' : ''}`}
          onClick={toggle}
          disabled={pending || !canEdit}
          title={canEdit ? undefined : "You don't have permission to change this"}
        >
          <span />
        </button>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Takes effect the next time the app opens or refreshes its account.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}
