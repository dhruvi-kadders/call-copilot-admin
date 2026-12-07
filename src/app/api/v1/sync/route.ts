import { desktopRoute } from '@/lib/desktop/route'
import { syncPushSchema } from '@/lib/desktop/schemas'
import { DOCS_BUCKET, SYNC_MAX_PUSH_BYTES, SYNC_MAX_RECORD_BYTES, SYNC_PAGE, docPath, pageRecords, type SyncRow } from '@/lib/desktop/sync'
import { AppError } from '@/lib/errors'
import { json, parseJson } from '@/lib/http'
import { rpc, serviceClient } from '@/lib/supabase/service'

/**
 * Pull: everything this candidate saved from any computer, changed after `after` (a rev).
 * Returns a page; call again with `next` until it is null.
 */
export const GET = desktopRoute(async (req, { userId }) => {
  const after = Number(new URL(req.url).searchParams.get('after') ?? 0)
  if (!Number.isSafeInteger(after) || after < 0) throw new AppError('invalid_request', 400, 'after must be a number.')
  const { data, error } = await serviceClient()
    .from('candidate_records')
    .select('kind, id, data, has_file, deleted, updated_at, rev')
    .eq('user_id', userId)
    .gt('rev', after)
    .order('rev', { ascending: true })
    .limit(SYNC_PAGE)
  if (error) {
    console.error('[sync] pull failed:', error.message)
    throw new AppError('internal', 500, 'Could not load your saved data.')
  }
  const rows = (data ?? []) as SyncRow[]
  const records = pageRecords(rows)
  const more = records.length < rows.length || rows.length === SYNC_PAGE
  const last = records.at(-1)?.rev ?? after
  return json({ records, cursor: last, next: more ? last : null })
})

/** Push: sessions, resumes/documents and mock interviews saved on this computer (newest wins). */
export const POST = desktopRoute(async (req, { userId }) => {
  const { records } = await parseJson(req, syncPushSchema, SYNC_MAX_PUSH_BYTES)
  for (const r of records) {
    if (!r.deleted && !r.data) throw new AppError('invalid_request', 400, `records: ${r.kind} ${r.id} has no data.`)
    if (r.data && JSON.stringify(r.data).length > SYNC_MAX_RECORD_BYTES)
      throw new AppError('too_large', 413, `records: ${r.kind} ${r.id} is too large to sync.`)
  }
  const applied = await rpc<number>('sync_put', { p_user: userId, p_records: records })
  // Deleted documents: remove their PDFs too (best effort).
  const gone = records.filter((r) => r.kind === 'doc' && r.deleted).map((r) => docPath(userId, r.id))
  if (gone.length) {
    const { error } = await serviceClient().storage.from(DOCS_BUCKET).remove(gone)
    if (error) console.error('[sync] could not remove PDFs:', error.message)
  }
  return json({ applied })
})
