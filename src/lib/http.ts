import 'server-only'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from './errors'

export function json<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, { ...init, headers: { 'Cache-Control': 'no-store', ...(init?.headers ?? {}) } })
}

/** Uniform error body: { error: { code, message } }. Never leaks internals. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof AppError) return json({ error: { code: err.code, message: err.message } }, { status: err.status })
  console.error('[api] unexpected error', err instanceof Error ? err.message : err)
  return json({ error: { code: 'internal', message: 'Something went wrong. Please try again.' } }, { status: 500 })
}

export async function parseJson<S extends z.ZodType>(req: Request, schema: S, maxBytes = 256_000): Promise<z.infer<S>> {
  const len = Number(req.headers.get('content-length') ?? 0)
  if (len > maxBytes) throw new AppError('too_large', 413, 'Request is too large.')
  let body: unknown
  try {
    const text = await req.text()
    if (text.length > maxBytes) throw new AppError('too_large', 413, 'Request is too large.')
    body = text ? JSON.parse(text) : {}
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError('bad_json', 400, 'Request body must be JSON.')
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    const first = parsed.error.issues[0]
    throw new AppError('invalid_request', 400, first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request.')
  }
  return parsed.data
}
