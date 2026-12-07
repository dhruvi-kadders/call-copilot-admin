import { describe, expect, it } from 'vitest'
import { docPath, pageRecords, type SyncRow } from '@/lib/desktop/sync'
import { syncPushSchema } from '@/lib/desktop/schemas'

const row = (id: string, rev: number, size = 10): SyncRow => ({
  kind: 'session', id, data: { t: 'x'.repeat(size) }, has_file: false, deleted: false, updated_at: '5', rev: String(rev)
})

describe('sync paging', () => {
  it('maps rows to records with numbers', () => {
    expect(pageRecords([row('a', 7)])[0]).toMatchObject({ id: 'a', rev: 7, updatedAt: 5, hasFile: false })
  })
  it('cuts a page by size but always returns at least one record', () => {
    const rows = [row('a', 1, 600), row('b', 2, 600), row('c', 3, 600)]
    expect(pageRecords(rows, 1300).map((r) => r.id)).toEqual(['a', 'b'])
    expect(pageRecords([row('big', 1, 5000)], 100)).toHaveLength(1)
  })
})

describe('sync input', () => {
  it('accepts sessions, docs and mock interviews and rejects odd ids', () => {
    expect(syncPushSchema.safeParse({ records: [{ kind: 'doc', id: 'a1-b2', updatedAt: 1, data: {} }] }).success).toBe(true)
    expect(syncPushSchema.safeParse({ records: [{ kind: 'doc', id: '../x', updatedAt: 1, data: {} }] }).success).toBe(false)
    expect(syncPushSchema.safeParse({ records: [{ kind: 'other', id: 'a', updatedAt: 1 }] }).success).toBe(false)
  })
  it('stores PDFs under the candidate folder', () => {
    expect(docPath('u1', 'd1')).toBe('u1/d1.pdf')
  })
})

import { buildHistoryPage } from '@/lib/desktop/history'

describe('history page', () => {
  const s = (id: string) => ({
    id, kind: 'live' as const, title: 'Acme · Dev', started_at: '2026-12-01T10:00:00Z', ended_at: '2026-12-01T10:30:00Z',
    minutes_charged: 30, answer_count: 1, mock_score: null, mock_report: null, client_ref: null
  })
  const m = (sid: string, seq: number, text: string) => ({ usage_session_id: sid, seq, type: 'transcript' as const, speaker: 'them', question: null, text, at: '2026-12-01T10:01:00Z' })
  it('attaches each session its own messages in order', () => {
    const page = buildHistoryPage([s('a'), s('b')], [m('b', 2, 'b2'), m('a', 1, 'a1'), m('b', 1, 'b1')])
    expect(page.map((p) => p.messages.map((x) => x.text))).toEqual([['a1'], ['b1', 'b2']])
    expect(page[0]).toMatchObject({ id: 'a', startedAt: '2026-12-01T10:00:00Z', clientRef: null })
  })
  it('stops before the size cap but returns at least one session', () => {
    const big = Array.from({ length: 50 }, (_, i) => m('a', i, 'x'.repeat(100)))
    expect(buildHistoryPage([s('a'), s('b')], big, 1000).map((p) => p.id)).toEqual(['a'])
  })
})
