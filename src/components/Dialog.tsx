'use client'
import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'

/** Accessible modal built on <dialog> (focus trap, Esc to close). */
export function Dialog(props: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (props.open && !d.open) d.showModal()
    if (!props.open && d.open) d.close()
  }, [props.open])
  return (
    <dialog ref={ref} className="dialog" onClose={props.onClose} aria-label={props.title} style={props.width ? { width: props.width } : undefined}>
      {props.open && (
        <>
          <div className="dialog-head">
            <div>
              <h2>{props.title}</h2>
              {props.description && <p>{props.description}</p>}
            </div>
            <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={props.onClose}>
              <Icon name="close" size={18} />
            </button>
          </div>
          {props.children}
        </>
      )}
    </dialog>
  )
}
