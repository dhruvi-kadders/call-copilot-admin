import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Keeps the admin's Supabase session cookie fresh. Pages and actions do their
 * own role checks; this only refreshes tokens and sends signed-out visitors
 * to /login. Desktop API routes (/api/v1) use bearer tokens and are skipped.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) response.cookies.set(name, value, options)
      }
    }
  })
  const { data } = await supabase.auth.getUser()
  const path = request.nextUrl.pathname
  const isPublic = path === '/login' || path.startsWith('/auth/')
  if (!data.user && !isPublic && !path.startsWith('/api/')) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }
  return response
}

export const config = {
  matcher: ['/((?!api/v1|api/cron|_next/static|_next/image|favicon.ico|icon.svg).*)']
}
