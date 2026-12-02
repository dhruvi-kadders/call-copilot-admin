/**
 * Small fixed-window limiter kept in memory. On Vercel each function instance
 * has its own memory, so this is a best-effort guard against runaway clients,
 * not a hard global limit. (Spend is bounded anyway: AI routes require a
 * running, metered session.)
 */
export class RateLimiter {
  private hits = new Map<string, { windowStart: number; count: number }>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number
  ) {}

  /** Returns true when allowed. */
  take(key: string, now = Date.now()): boolean {
    const entry = this.hits.get(key)
    if (!entry || now - entry.windowStart >= this.windowMs) {
      this.hits.set(key, { windowStart: now, count: 1 })
      if (this.hits.size > 10_000) this.prune(now)
      return true
    }
    if (entry.count >= this.limit) return false
    entry.count++
    return true
  }

  private prune(now: number): void {
    for (const [k, v] of this.hits) if (now - v.windowStart >= this.windowMs) this.hits.delete(k)
  }
}
