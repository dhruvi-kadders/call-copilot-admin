'use client'
import { useState } from 'react'
import { Icon } from './Icon'

export const PAGE_SIZE = 25

/**
 * Client-side paging for a list that is already loaded. Call `reset()` when the search,
 * filter or sort changes. The page is clamped, so a shorter list never leaves you past the end.
 */
export function usePagination<T>(items: T[], size = PAGE_SIZE) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(page, pages)
  return {
    pageItems: items.slice((current - 1) * size, current * size),
    reset: () => setPage(1),
    pager: { page: current, pages, total: items.length, size, onPage: setPage }
  }
}

/** Page numbers to show: first, last, and the current one with its neighbours; gaps become null. */
export function pageList(page: number, pages: number): (number | null)[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages))
  const out: (number | null)[] = []
  let prev = 0
  for (const p of [...keep].sort((a, b) => a - b)) {
    if (p - prev > 1) out.push(null)
    out.push(p)
    prev = p
  }
  return out
}

/** "Showing 26–50 of 53" with Prev, page numbers and Next. Hidden when everything fits on one page. */
export function Pager({ page, pages, total, size, onPage, label }: { page: number; pages: number; total: number; size: number; onPage: (p: number) => void; label: string }) {
  if (pages <= 1) return null
  const from = (page - 1) * size + 1
  const to = Math.min(page * size, total)
  return (
    <nav className="pager" aria-label={label}>
      <span className="muted">
        Showing {from}–{to} of {total}
      </span>
      <div className="pager-buttons">
        <button type="button" className="btn btn-sm" disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <Icon name="back" size={14} /> Prev
        </button>
        {pageList(page, pages).map((p, i) =>
          p === null ? (
            <span key={`gap-${i}`} className="pager-gap" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={`btn btn-sm pager-num ${p === page ? 'active' : ''}`}
              aria-current={p === page ? 'page' : undefined}
              aria-label={`Page ${p}`}
              onClick={() => onPage(p)}
            >
              {p}
            </button>
          )
        )}
        <button type="button" className="btn btn-sm" disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          Next <Icon name="next" size={14} />
        </button>
      </div>
    </nav>
  )
}
