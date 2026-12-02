/** 90 -> "1 h 30 m", 60 -> "1 h", 5 -> "5 m". */
export function formatMinutes(min: number): string {
  const sign = min < 0 ? '-' : ''
  const m = Math.abs(Math.round(min))
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h && r) return `${sign}${h} h ${r} m`
  if (h) return `${sign}${h} h`
  return `${sign}${r} m`
}

/** Hours with up to 2 decimals: 90 -> "1.5". */
export function hours(min: number): string {
  return String(Math.round((min / 60) * 100) / 100)
}

export function hoursLabel(min: number): string {
  const h = hours(min)
  return `${h} ${h === '1' ? 'hour' : 'hours'}`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

/** "Now" / "Today" / "Yesterday" / "27 Nov". */
export function relativeDay(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '—'
  const d = new Date(iso)
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(d)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(d)
}

export function durationBetween(startIso: string, endIso: string | null, now = Date.now()): string {
  const ms = (endIso ? new Date(endIso).getTime() : now) - new Date(startIso).getTime()
  return formatMinutes(Math.max(0, Math.round(ms / 60_000)))
}
