import { desktopRoute } from '@/lib/desktop/route'
import { syncFileSchema } from '@/lib/desktop/schemas'
import { DOCS_BUCKET, docPath } from '@/lib/desktop/sync'
import { serverEnv } from '@/lib/env'
import { AppError } from '@/lib/errors'
import { json, parseJson } from '@/lib/http'
import { rpc, serviceClient } from '@/lib/supabase/service'

/**
 * Original resume/document PDFs. The file itself never passes through this server:
 *  - upload:   returns a short-lived signed URL; the desktop PUTs the PDF straight to Storage
 *  - uploaded: the desktop confirms, so other computers know a PDF is available
 *  - download: returns a short-lived signed URL to fetch the PDF
 */
export const POST = desktopRoute(async (req, { userId }) => {
  const { id, op } = await parseJson(req, syncFileSchema)
  const db = serviceClient()
  const { data: rec } = await db
    .from('candidate_records')
    .select('has_file, deleted')
    .eq('user_id', userId)
    .eq('kind', 'doc')
    .eq('id', id)
    .maybeSingle()
  if (!rec || rec.deleted) throw new AppError('not_found', 404, 'Document not found.')
  const bucket = db.storage.from(DOCS_BUCKET)
  const path = docPath(userId, id)

  if (op === 'upload') {
    const { data, error } = await bucket.createSignedUploadUrl(path, { upsert: true })
    if (error || !data) {
      console.error('[sync] signed upload failed:', error?.message)
      throw new AppError('storage_unavailable', 503, 'Could not save the PDF right now.')
    }
    // Storage's gateway expects the project's public (anon) key alongside the signed token.
    return json({ url: data.signedUrl, headers: { apikey: serverEnv().NEXT_PUBLIC_SUPABASE_ANON_KEY } })
  }
  if (op === 'uploaded') {
    await rpc<boolean>('sync_mark_file', { p_user: userId, p_id: id })
    return json({ ok: true })
  }
  if (!rec.has_file) throw new AppError('not_found', 404, 'No PDF saved for this document.')
  const { data, error } = await bucket.createSignedUrl(path, 120)
  if (error || !data) throw new AppError('not_found', 404, 'No PDF saved for this document.')
  return json({ url: data.signedUrl })
})
