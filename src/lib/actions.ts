import 'server-only'
import { AppError } from './errors'

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

/** Runs a server action body and converts known errors into a message for the form. */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: e.message }
    console.error('[action] unexpected error', e instanceof Error ? e.message : e)
    return { ok: false, error: 'Something went wrong. Please try again.' }
  }
}
