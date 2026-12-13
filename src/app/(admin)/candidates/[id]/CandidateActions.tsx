'use client'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { Dialog } from '@/components/Dialog'
import { Icon } from '@/components/Icon'
import { formatMinutes } from '@/lib/format'
import { adjustHours, deleteCandidate, regenerateCode, revokeCandidate, type CodeResult } from '../actions'
import { CodeResultView } from '../CodeResultView'

type Open = null | 'hours' | 'code' | 'revoke' | 'delete'
const TILES = [1, 2, 3, 5, 10]

export function CandidateActions(props: {
  candidateId: string
  name: string
  minutesLeft: number
  revoked: boolean
  canCredits: boolean
  canAccess: boolean
  email: string
  canDelete: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState<Open>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [mode, setMode] = useState<'add' | 'remove'>('add')
  const [amount, setAmount] = useState<number | 'custom'>(1)
  const [custom, setCustom] = useState('')
  const [code, setCode] = useState<CodeResult | null>(null)
  const [confirmEmail, setConfirmEmail] = useState('')

  const close = () => {
    setOpen(null)
    setError(null)
    setCode(null)
    setConfirmEmail('')
    setMode('add')
    setAmount(1)
    setCustom('')
  }
  const hoursValue = amount === 'custom' ? Number(custom) || 0 : amount
  const afterMinutes = props.minutesLeft + Math.round(hoursValue * 60) * (mode === 'add' ? 1 : -1)

  function submitHours(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const note = String(new FormData(e.currentTarget).get('note') ?? '')
    start(async () => {
      const r = await adjustHours({ candidateId: props.candidateId, hours: mode === 'add' ? hoursValue : -hoursValue, note })
      if (!r.ok) return setError(r.error)
      close()
      router.refresh()
    })
  }

  function simple(fn: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      const r = await fn()
      if (!r.ok) return setError(r.error ?? 'Failed')
      close()
      router.refresh()
    })
  }

  return (
    <div className="actions">
      {props.canCredits && (
        <button className="btn btn-primary" onClick={() => setOpen('hours')} disabled={props.revoked}>
          <Icon name="plus" strokeWidth={2.4} /> Add hours
        </button>
      )}
      {props.canAccess && (
        <>
          <button className="btn" onClick={() => setOpen('code')}>{props.revoked ? 'Restore with new code' : 'Regenerate code'}</button>
          {!props.revoked && <button className="btn btn-danger" onClick={() => setOpen('revoke')}>Revoke access</button>}
        </>
      )}
      {props.canDelete && <button className="btn btn-danger" onClick={() => setOpen('delete')}>Delete candidate</button>}

      <Dialog open={open === 'hours'} onClose={close} title={mode === 'add' ? 'Add hours' : 'Remove hours'} description={`${props.name} has ${formatMinutes(props.minutesLeft)} left.`}>
        <form onSubmit={submitHours}>
          <div className="dialog-body">
            <div className="tiles">
              {TILES.map((h) => (
                <button type="button" key={h} className="tile" aria-pressed={amount === h} onClick={() => setAmount(h)}>
                  {mode === 'add' ? '+' : '−'}{h} h
                </button>
              ))}
              <button type="button" className="tile" aria-pressed={amount === 'custom'} onClick={() => setAmount('custom')}>Custom</button>
            </div>
            {amount === 'custom' && (
              <input className="input" type="number" min={0.25} max={1000} step={0.25} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Hours, e.g. 1.5" aria-label="Custom hours" required />
            )}
            <label className="field">
              <span>Note <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
              <input className="input" name="note" maxLength={300} placeholder="e.g. Extra practice before final round" />
            </label>
            <p className="muted" style={{ margin: 0 }}>
              After this: <strong className="num" style={{ color: afterMinutes < 0 ? 'var(--danger)' : 'var(--text)' }}>{formatMinutes(afterMinutes)}</strong>
            </p>
            {error && <p className="form-error" role="alert">{error}</p>}
          </div>
          <div className="dialog-foot" style={{ justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setMode(mode === 'add' ? 'remove' : 'add')}>
              {mode === 'add' ? 'Remove hours instead' : 'Add hours instead'}
            </button>
            <div className="actions">
              <button type="button" className="btn" onClick={close}>Cancel</button>
              <button className={`btn ${mode === 'add' ? 'btn-primary' : 'btn-danger'}`} disabled={pending || hoursValue <= 0 || afterMinutes < 0}>
                {pending ? 'Saving…' : mode === 'add' ? 'Add hours' : 'Remove hours'}
              </button>
            </div>
          </div>
        </form>
      </Dialog>

      <Dialog open={open === 'code'} onClose={close} title={code ? 'New access code' : 'Regenerate access code'} description={code ? 'Shown once. Share it with the candidate.' : undefined}>
        {code ? (
          <CodeResultView result={code} onDone={() => { close(); router.refresh() }} />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              start(async () => {
                const r = await regenerateCode({ candidateId: props.candidateId })
                if (r.ok) setCode(r.data)
                else setError(r.error)
              })
            }}
          >
            <div className="dialog-body">
              <p style={{ margin: 0 }}>The old code stops working and {props.name} is signed out of the desktop app. They sign in again with the new code, on any computer.</p>
              <p className="muted" style={{ margin: 0 }}>The new code is emailed to the candidate and shown to you once.</p>
              {error && <p className="form-error" role="alert">{error}</p>}
            </div>
            <div className="dialog-foot">
              <button type="button" className="btn" onClick={close}>Cancel</button>
              <button className="btn btn-primary" disabled={pending}>{pending ? 'Creating…' : 'Create new code'}</button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={open === 'delete'} onClose={close} title="Delete candidate?">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            start(async () => {
              const r = await deleteCandidate({ candidateId: props.candidateId, confirmEmail })
              if (!r.ok) return setError(r.error)
              close()
              router.push('/candidates')
              router.refresh()
            })
          }}
        >
          <div className="dialog-body">
            <p style={{ margin: 0 }}>
              This permanently deletes {props.name} and all their data: sessions, transcripts, answers, hours history, resumes and access codes. It cannot be undone.
            </p>
            <p className="muted" style={{ margin: 0 }}>Their computer is signed out. Files already saved on that computer are not removed.</p>
            <label className="field">
              <span>Type <strong>{props.email}</strong> to confirm</span>
              <input className="input" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} autoComplete="off" aria-label="Confirm candidate email" />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
          </div>
          <div className="dialog-foot">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button
              className="btn btn-danger"
              disabled={pending || confirmEmail.trim().toLowerCase() !== props.email.toLowerCase()}
            >
              {pending ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog open={open === 'revoke'} onClose={close} title="Revoke access?">
        <div className="dialog-body">
          <p style={{ margin: 0 }}>{props.name} is signed out immediately and any running session ends. Their history stays. You can restore access later with a new code.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-foot">
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn btn-danger" disabled={pending} onClick={() => simple(() => revokeCandidate(props.candidateId))}>{pending ? 'Revoking…' : 'Revoke access'}</button>
        </div>
      </Dialog>
    </div>
  )
}
