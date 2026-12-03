'use client'
import { CopyButton } from '@/components/CopyButton'
import { hoursLabel } from '@/lib/format'
import type { CodeResult } from './actions'

export function CodeResultView({ result, onDone }: { result: CodeResult; onDone: () => void }) {
  return (
    <>
      <div className="dialog-body">
        <p style={{ margin: 0 }}>
          <strong>{result.name}</strong> ({result.email}) has <strong>{hoursLabel(result.minutes)}</strong>.
        </p>
        <div className="code-box">
          <span className="mono" aria-label="Access code">{result.code}</span>
          <CopyButton text={result.code} />
        </div>
        <ul className="muted" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Works once, on one computer, and expires in 7 days.</li>
          <li>We only store a hash: it can&apos;t be shown again. Use Regenerate code if it&apos;s lost.</li>
        </ul>
        {result.emailed ? (
          <p className="form-ok" role="status">Emailed to {result.email}.</p>
        ) : (
          <p className="form-error" role="alert">Not emailed. {result.emailError} Copy the code and share it yourself.</p>
        )}
      </div>
      <div className="dialog-foot">
        <button className="btn btn-primary" onClick={onDone}>Done</button>
      </div>
    </>
  )
}
