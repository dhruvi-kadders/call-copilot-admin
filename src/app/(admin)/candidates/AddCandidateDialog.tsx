'use client'
import { useState, useTransition, type FormEvent } from 'react'
import { Dialog } from '@/components/Dialog'
import { createCandidate, type CodeResult } from './actions'
import { CodeResultView } from './CodeResultView'

const TILES = [1, 2, 3, 5, 10]

export function AddCandidateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [hoursChoice, setHoursChoice] = useState<number | 'custom'>(2)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CodeResult | null>(null)
  const [pending, start] = useTransition()

  function close() {
    setError(null)
    setResult(null)
    setHoursChoice(2)
    onClose()
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const hours = hoursChoice === 'custom' ? Number(f.get('customHours')) : hoursChoice
    setError(null)
    start(async () => {
      const r = await createCandidate({
        fullName: String(f.get('fullName') ?? ''),
        email: String(f.get('email') ?? ''),
        hours,
        sendEmail: f.get('sendEmail') === 'on'
      })
      if (r.ok) setResult(r.data)
      else setError(r.error)
    })
  }

  if (result) {
    return (
      <Dialog open={open} onClose={close} title="Access code created" description="Shown once. Share it with the candidate.">
        <CodeResultView result={result} onDone={close} />
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onClose={close} title="Add candidate" description="They'll sign in to the desktop app with an access code.">
      <form onSubmit={onSubmit}>
        <div className="dialog-body">
          <label className="field">
            <span>Candidate name</span>
            <input className="input" name="fullName" required maxLength={120} autoComplete="off" />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" name="email" type="email" required autoComplete="off" />
          </label>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={{ fontWeight: 550, marginBottom: 8 }}>Hours to give</legend>
            <div className="tiles">
              {TILES.map((h) => (
                <button type="button" key={h} className="tile" aria-pressed={hoursChoice === h} onClick={() => setHoursChoice(h)}>
                  {h} h
                </button>
              ))}
              <button type="button" className="tile" aria-pressed={hoursChoice === 'custom'} onClick={() => setHoursChoice('custom')}>
                Custom
              </button>
            </div>
            {hoursChoice === 'custom' && (
              <input className="input" style={{ marginTop: 10 }} name="customHours" type="number" min={0} max={1000} step={0.25} placeholder="Hours, e.g. 1.5" required aria-label="Custom hours" />
            )}
            <small>1 credit = 1 hour. Usage is counted per minute.</small>
          </fieldset>
          <label className="check">
            <input type="checkbox" name="sendEmail" defaultChecked />
            Email the access code to the candidate
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button className="btn btn-primary" disabled={pending}>{pending ? 'Creating…' : 'Create & get code'}</button>
        </div>
      </form>
    </Dialog>
  )
}
