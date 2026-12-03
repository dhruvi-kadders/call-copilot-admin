import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { serverEnv } from '../env'

/** Supabase client acting as the signed-in admin (RLS applies). */
export async function userClient() {
  // Read cookies first: it marks the page as dynamic, so Next.js never tries to
  // prerender admin pages at build time (when env vars may not be available).
  const store = await cookies()
  const env = serverEnv()
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options)
        } catch {
          // Called from a Server Component: the proxy refreshes cookies instead.
        }
      }
    }
  })
}
