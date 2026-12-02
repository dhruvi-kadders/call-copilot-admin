import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { serverEnv } from '../env'
import { fromDbError } from '../errors'

let client: SupabaseClient | undefined

/** Service-role client. Bypasses RLS: use only on the server, after checking the caller. */
export function serviceClient(): SupabaseClient {
  if (!client) {
    const env = serverEnv()
    client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  }
  return client
}

/** Calls one of our SQL functions and maps its errors to AppError. */
export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await serviceClient().rpc(fn, args)
  if (error) {
    const appErr = fromDbError(error)
    if (appErr.code === 'internal') console.error(`[rpc] ${fn} failed: ${error.message}`)
    throw appErr
  }
  return data as T
}
