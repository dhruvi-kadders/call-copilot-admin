'use client'
import { useEffect, useRef, useState } from 'react'

export type AdminRole = 'admin' | 'super_admin'

export const ROLES: { id: AdminRole; label: string; hint: string; tone: string }[] = [
  { id: 'admin', label: 'Admin', hint: 'Only the permissions you choose', tone: 'chip-blue' },
  { id: 'super_admin', label: 'Super admin', hint: 'Full access, admins, API keys and Settings', tone: 'chip-purple' }
]

/** Role chip with a dropdown (like the role picker in the mockup). Calls onPick only for a different role. */
export function RoleMenu({ value, onPick, disabled }: { value: AdminRole; onPick: (role: AdminRole) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  // The table scrolls sideways, which would clip a normal dropdown, so the list is fixed-positioned.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  function toggle() {
    if (open) return setOpen(false)
    const r = triggerRef.current?.getBoundingClientRect()
    if (r) setPos({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 336) })
    setOpen(true)
  }
  const current = ROLES.find((r) => r.id === value)!

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const close = () => setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <div className="role-menu" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className="role-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Role: ${current.label}. Change role`}
        disabled={disabled}
        onClick={toggle}
      >
        <span className={`chip plain ${current.tone}`}>{current.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="role-pop" role="listbox" aria-label="Choose a role" style={pos ? { top: pos.top, left: pos.left } : undefined}>
          {ROLES.map((r) => (
            <li key={r.id} role="option" aria-selected={r.id === value}>
              <button
                type="button"
                className="role-opt"
                onClick={() => {
                  setOpen(false)
                  if (r.id !== value) onPick(r.id)
                }}
              >
                <span className={`chip plain ${r.tone}`}>{r.label}</span>
                <span className="role-hint">{r.hint}</span>
                <span className="role-check" aria-hidden="true">{r.id === value ? '✓' : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
