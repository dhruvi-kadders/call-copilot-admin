'use client'
import { useState } from 'react'
import { Icon } from './Icon'

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
      }}
    >
      <Icon name="copy" />
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </button>
  )
}
