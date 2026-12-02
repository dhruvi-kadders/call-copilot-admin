import type { EmailOtpType } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { userClient } from '@/lib/supabase/server'

const TYPES: EmailOtpType[] = ['invite', 'recovery', 'magiclink', 'email', 'signup', 'email_change']

/**
 * Landing page for Supabase email links (invite, password reset).
 * Needs the Supabase email templates to link to:
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite      (Invite user)
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/auth/set-password   (Reset password)
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl
  const tokenHash = url.searchParams.get('token_hash')
  const type = url.searchParams.get('type') as EmailOtpType | null
  const nextParam = url.searchParams.get('next') ?? ''
  const fallback = type === 'invite' || type === 'recovery' ? '/auth/set-password' : '/candidates'
  const next = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : fallback

  if (tokenHash && type && TYPES.includes(type)) {
    const supabase = await userClient()
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) return NextResponse.redirect(new URL(next, url.origin))
  }
  const login = new URL('/login', url.origin)
  login.searchParams.set('error', 'link')
  return NextResponse.redirect(login)
}
