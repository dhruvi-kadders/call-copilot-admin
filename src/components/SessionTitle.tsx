const TILE_BG = ['#eef2ff', '#ecfdf5', '#fef3c7', '#fce7f3', '#e0f2fe', '#f3e8ff', '#ffedd5', '#f1f5f9']
const TILE_FG = ['#4338ca', '#047857', '#b45309', '#be185d', '#0369a1', '#7e22ce', '#c2410c', '#334155']

/**
 * Company letter tile, company and role, as the desktop dashboard shows a session.
 * The desktop stores a live session's title as "Company · Role" (role optional).
 */
export function SessionTitle({ title, kind }: { title: string; kind: 'live' | 'mock' | string }) {
  const fallback = kind === 'mock' ? 'Mock interview' : 'Live session'
  const text = title?.trim() || fallback
  const cut = text.lastIndexOf(' · ')
  const company = cut > 0 ? text.slice(0, cut) : text
  const role = cut > 0 ? text.slice(cut + 3) : ''

  const words = company.split(/\s+/).filter(Boolean)
  const letters = (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2)).toUpperCase()
  let h = 0
  for (const c of company) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const i = h % TILE_BG.length

  return (
    <div className="session-cell" title={text}>
      <span className="company-tile" aria-hidden="true" style={{ background: TILE_BG[i], color: TILE_FG[i] }}>{letters}</span>
      <div className="session-cell-text">
        <span className="session-company">{company}</span>
        {role && <span className="session-role">{role}</span>}
      </div>
    </div>
  )
}
