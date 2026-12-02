'use client'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { Icon } from '@/components/Icon'
import { formatDateTime } from '@/lib/format'
import type { AppSettings, ProviderKey } from '@/lib/types'
import { replaceKey, saveSettings, testSavedKey } from './actions'

const PROVIDERS = [
  { id: 'anthropic' as const, name: 'Anthropic (Claude)', use: 'AI answers, question detection and mock interview questions/scoring.', placeholder: 'sk-ant-…' },
  { id: 'deepgram' as const, name: 'Deepgram', use: 'Speech-to-text and the mock interviewer voice.', placeholder: 'Deepgram API key' }
]
const VOICES = ['thalia', 'athena', 'helena', 'andromeda', 'apollo', 'odysseus', 'orion', 'zeus']

type KeyRow = ProviderKey & { updatedByName: string | null }

function KeyCard({ meta, row }: { meta: (typeof PROVIDERS)[number]; row?: KeyRow }) {
  const router = useRouter()
  const [editing, setEditing] = useState(!row)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const key = String(new FormData(e.currentTarget).get('key') ?? '')
    setError(null)
    setNotice(null)
    start(async () => {
      const r = await replaceKey({ provider: meta.id, key })
      if (!r.ok) return setError(r.error)
      setEditing(false)
      setNotice('Key tested and saved. New requests use it within a minute.')
      router.refresh()
    })
  }

  function onTest() {
    setError(null)
    setNotice(null)
    start(async () => {
      const r = await testSavedKey(meta.id)
      if (!r.ok) setError(r.error)
      else if (!r.data.ok) setError(r.data.error ?? 'The key did not work.')
      else setNotice('The key works.')
      router.refresh()
    })
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{meta.name}</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>{meta.use}</p>
        </div>
        {row ? (
          <span className={`chip ${row.status === 'ok' ? 'chip-green' : 'chip-red'}`}>
            {row.status === 'ok' ? 'Working' : 'Failing'}{row.last_checked_at ? ` · checked ${formatDateTime(row.last_checked_at)}` : ''}
          </span>
        ) : (
          <span className="chip chip-orange">Not set</span>
        )}
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {row?.status === 'failing' && (
          <div className="banner" role="alert"><Icon name="alert" /> {row.last_error ?? 'The provider rejected this key.'} Replace it to restore service.</div>
        )}
        {row && (
          <dl className="kv" style={{ margin: 0 }}>
            <dt>Key</dt>
            <dd className="mono">••••••••••••{row.last4}</dd>
            <dt>Updated</dt>
            <dd>{formatDateTime(row.updated_at)}{row.updatedByName ? ` by ${row.updatedByName}` : ''}</dd>
          </dl>
        )}
        {editing ? (
          <form onSubmit={onSave} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: '1 1 320px' }}>
              <span>{row ? 'New key' : 'API key'}</span>
              <input className="input mono" name="key" type="password" autoComplete="off" spellCheck={false} placeholder={meta.placeholder} required minLength={16} />
              <small>We test it with {meta.name.split(' ')[0]} before saving. Running sessions finish on the old key.</small>
            </label>
            <div className="actions" style={{ paddingBottom: 26 }}>
              {row && <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>}
              <button className="btn btn-primary" disabled={pending}>{pending ? 'Testing…' : 'Test & save'}</button>
            </div>
          </form>
        ) : (
          <div className="actions">
            <button className="btn" onClick={onTest} disabled={pending}>{pending ? 'Testing…' : 'Test'}</button>
            <button className="btn" onClick={() => setEditing(true)}>Replace key</button>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-ok" role="status">{notice}</p>}
      </div>
    </section>
  )
}

function DefaultsForm({ settings }: { settings: AppSettings }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setError(null)
    setSaved(false)
    start(async () => {
      const r = await saveSettings({
        answer_model: String(f.get('answer_model')),
        fast_model: String(f.get('fast_model')),
        stt_model: String(f.get('stt_model')),
        default_voice: String(f.get('default_voice')),
        transcript_retention_days: Number(f.get('transcript_retention_days')),
        min_start_minutes: Number(f.get('min_start_minutes'))
      })
      if (!r.ok) return setError(r.error)
      setSaved(true)
      router.refresh()
    })
  }

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Defaults</h2>
          <p className="muted" style={{ margin: '4px 0 0' }}>The desktop app picks these up when the next session starts. Last changed {formatDateTime(settings.updated_at)}.</p>
        </div>
      </div>
      <form onSubmit={onSubmit} className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
        <datalist id="claude-models">
          <option value="claude-sonnet-4-5" />
          <option value="claude-haiku-4-5" />
          <option value="claude-opus-4-5" />
        </datalist>
        <label className="field"><span>Answer model</span><input className="input mono" name="answer_model" list="claude-models" defaultValue={settings.answer_model} required /><small>Live answers, mock questions and scoring.</small></label>
        <label className="field"><span>Fast model</span><input className="input mono" name="fast_model" list="claude-models" defaultValue={settings.fast_model} required /><small>Question detection.</small></label>
        <label className="field"><span>Transcription model</span><input className="input mono" name="stt_model" defaultValue={settings.stt_model} required /><small>Deepgram model, e.g. nova-3.</small></label>
        <label className="field">
          <span>Default interviewer voice</span>
          <select className="select" name="default_voice" defaultValue={settings.default_voice}>
            {VOICES.map((v) => <option key={v} value={`aura-2-${v}-en`}>{v[0]!.toUpperCase() + v.slice(1)}</option>)}
          </select>
        </label>
        <label className="field"><span>Keep transcripts (days)</span><input className="input" type="number" name="transcript_retention_days" min={7} max={3650} defaultValue={settings.transcript_retention_days} required /></label>
        <label className="field"><span>Minimum to start (minutes)</span><input className="input" type="number" name="min_start_minutes" min={1} max={60} defaultValue={settings.min_start_minutes} required /></label>
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 12, alignItems: 'center' }}>
          <button className="btn btn-primary" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</button>
          {saved && <span className="form-ok" role="status" style={{ padding: '6px 10px' }}>Saved</span>}
          {error && <span className="form-error" role="alert" style={{ padding: '6px 10px' }}>{error}</span>}
        </div>
      </form>
    </section>
  )
}

export function SettingsView({ keys, settings }: { keys: KeyRow[]; settings: AppSettings }) {
  return (
    <>
      {PROVIDERS.map((p) => <KeyCard key={p.id} meta={p} row={keys.find((k) => k.provider === p.id)} />)}
      <DefaultsForm settings={settings} />
    </>
  )
}
