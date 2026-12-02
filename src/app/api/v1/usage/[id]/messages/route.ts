import { z } from 'zod'
import { desktopRoute } from '@/lib/desktop/route'
import { messagesSchema } from '@/lib/desktop/schemas'
import { AppError } from '@/lib/errors'
import { json, parseJson } from '@/lib/http'
import { rpc } from '@/lib/supabase/service'

/** Uploads transcript lines and AI answers in batches. Retries are safe (deduplicated by seq). */
export const POST = desktopRoute<{ id: string }>(async (req, { userId }, { params }) => {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) throw new AppError('invalid_request', 400, 'Invalid session id.')
  const { messages } = await parseJson(req, messagesSchema, 1_000_000)
  const inserted = await rpc<number>('append_messages', { p_user: userId, p_usage: id, p_messages: messages })
  return json({ inserted })
})
