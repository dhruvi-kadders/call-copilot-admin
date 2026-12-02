import { describe, expect, it } from 'vitest'
import { candidateState } from '@/lib/candidates'
import { fromDbError } from '@/lib/errors'
import { formatMinutes, hours, relativeDay } from '@/lib/format'
import { buildUpstreamBody, MAX_OUTPUT_TOKENS, parseModelRole } from '@/lib/providers/anthropic'
import { isAllowedVoice } from '@/lib/providers/deepgram'
import { RateLimiter } from '@/lib/rate-limit'
import { messagesSchema, redeemSchema, startSchema } from '@/lib/desktop/schemas'

describe('candidate state', () => {
  const base = { status: 'active' as const, is_live: false, minutes_left: 30 }
  it('derives the label shown in the table', () => {
    expect(candidateState(base)).toBe('Active')
    expect(candidateState({ ...base, is_live: true })).toBe('Live')
    expect(candidateState({ ...base, status: 'invited' })).toBe('Not signed in')
    expect(candidateState({ ...base, minutes_left: 0 })).toBe('Out of credits')
    expect(candidateState({ ...base, status: 'revoked', is_live: true })).toBe('Revoked')
  })
})

describe('db errors', () => {
  it('maps raised SQL errors to safe messages and statuses', () => {
    expect(fromDbError({ message: 'insufficient_minutes' })).toMatchObject({ code: 'insufficient_minutes', status: 402 })
    expect(fromDbError({ message: 'invalid_code' })).toMatchObject({ status: 401 })
    const unknown = fromDbError({ message: 'relation "x" does not exist' })
    expect(unknown).toMatchObject({ code: 'internal', status: 500 })
    expect(unknown.message).not.toContain('relation')
  })
})

describe('formatting', () => {
  it('formats minutes and hours', () => {
    expect(formatMinutes(90)).toBe('1 h 30 m')
    expect(formatMinutes(60)).toBe('1 h')
    expect(formatMinutes(5)).toBe('5 m')
    expect(formatMinutes(-30)).toBe('-30 m')
    expect(hours(90)).toBe('1.5')
    expect(hours(20)).toBe('0.33')
  })
  it('describes days relative to now', () => {
    const now = new Date('2026-12-02T15:00:00')
    expect(relativeDay('2026-12-02T09:00:00', now)).toBe('Today')
    expect(relativeDay('2026-12-01T23:00:00', now)).toBe('Yesterday')
    expect(relativeDay(null, now)).toBe('—')
  })
})

describe('anthropic proxy body', () => {
  const models = { answer: 'claude-sonnet-4-5', fast: 'claude-haiku-4-5' }
  it('forces the configured model and caps max_tokens', () => {
    const out = buildUpstreamBody({ model: 'claude-opus-4-5', max_tokens: 99_999, messages: [], stream: true }, 'answer', models)
    expect(out).toMatchObject({ model: 'claude-sonnet-4-5', max_tokens: MAX_OUTPUT_TOKENS, stream: true })
    expect(buildUpstreamBody({ messages: [] }, 'fast', models)).toMatchObject({ model: 'claude-haiku-4-5', max_tokens: 1024 })
    expect(buildUpstreamBody({ messages: [], max_tokens: 0 }, 'fast', models).max_tokens).toBe(1)
  })
  it('only accepts "fast" as the alternative model role', () => {
    expect(parseModelRole('fast')).toBe('fast')
    expect(parseModelRole('opus')).toBe('answer')
    expect(parseModelRole(null)).toBe('answer')
  })
})

describe('rate limiter', () => {
  it('allows up to the limit per window', () => {
    const rl = new RateLimiter(2, 1000)
    expect([rl.take('a', 0), rl.take('a', 1), rl.take('a', 2), rl.take('b', 2)]).toEqual([true, true, false, true])
    expect(rl.take('a', 1000)).toBe(true)
  })
})

describe('desktop request schemas', () => {
  it('validates inputs', () => {
    expect(redeemSchema.safeParse({ code: 'K7QM-2XPA-9RTD', deviceId: 'abc' }).success).toBe(false)
    expect(redeemSchema.safeParse({ code: 'K7QM-2XPA-9RTD', deviceId: 'machine-1234' }).success).toBe(true)
    expect(startSchema.parse({ kind: 'mock' })).toEqual({ kind: 'mock', title: '' })
    expect(startSchema.safeParse({ kind: 'other' }).success).toBe(false)
    const msg = { seq: 1, type: 'transcript', speaker: 'them', text: 'Hi', at: '2026-12-02T10:00:00.000Z' }
    expect(messagesSchema.safeParse({ messages: [msg] }).success).toBe(true)
    expect(messagesSchema.safeParse({ messages: [{ ...msg, speaker: 'bot' }] }).success).toBe(false)
    expect(messagesSchema.safeParse({ messages: Array(201).fill(msg) }).success).toBe(false)
  })
  it('only allows Aura-2 English voices', () => {
    expect(isAllowedVoice('aura-2-thalia-en')).toBe(true)
    expect(isAllowedVoice('aura-2-thalia-en?x=1')).toBe(false)
  })
})
