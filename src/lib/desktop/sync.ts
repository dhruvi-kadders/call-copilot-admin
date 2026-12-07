import 'server-only'

/** Max JSON body a desktop may push in one request (Vercel's limit is 4.5 MB). */
export const SYNC_MAX_PUSH_BYTES = 4_000_000
/** One record (e.g. a long session with its transcript) may be at most this big. */
export const SYNC_MAX_RECORD_BYTES = 2_000_000
/** Keep each pull response comfortably under the response limit. */
export const SYNC_MAX_PULL_BYTES = 3_000_000
export const SYNC_PAGE = 50
export const DOCS_BUCKET = 'candidate-docs'

export const docPath = (userId: string, id: string): string => `${userId}/${id}.pdf`

export interface SyncRow {
  kind: string
  id: string
  data: Record<string, unknown> | null
  has_file: boolean
  deleted: boolean
  updated_at: number | string
  rev: number | string
}

/** Rows (ordered by rev) → response records, cut so the response stays under the size cap. */
export function pageRecords(rows: SyncRow[], maxBytes = SYNC_MAX_PULL_BYTES) {
  const records: { kind: string; id: string; data: Record<string, unknown> | null; hasFile: boolean; deleted: boolean; updatedAt: number; rev: number }[] = []
  let bytes = 0
  for (const r of rows) {
    const size = r.data ? JSON.stringify(r.data).length : 0
    if (records.length > 0 && bytes + size > maxBytes) break
    bytes += size
    records.push({ kind: r.kind, id: r.id, data: r.data, hasFile: r.has_file, deleted: r.deleted, updatedAt: Number(r.updated_at), rev: Number(r.rev) })
  }
  return records
}
