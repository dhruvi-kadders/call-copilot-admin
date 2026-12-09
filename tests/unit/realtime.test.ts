import { describe, expect, it } from 'vitest'
import { candidateChannel } from '@/lib/desktop/realtime'

describe('candidate realtime channel', () => {
  const secret = 'x'.repeat(40)
  it('is stable per candidate and different between candidates', () => {
    const a = candidateChannel('11111111-1111-1111-1111-111111111111', secret)
    expect(a).toBe(candidateChannel('11111111-1111-1111-1111-111111111111', secret))
    expect(a).not.toBe(candidateChannel('22222222-2222-2222-2222-222222222222', secret))
    expect(a).toMatch(/^acct-[0-9a-f]{40}$/)
  })
  it("can't be worked out from the candidate id without the server secret", () => {
    const id = '11111111-1111-1111-1111-111111111111'
    expect(candidateChannel(id, secret)).not.toContain('1111')
    expect(candidateChannel(id, secret)).not.toBe(candidateChannel(id, 'y'.repeat(40)))
  })
})
