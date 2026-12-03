import type { EmailOtpType } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { userClient } from '@/lib/supabase/server'

const TYPES: EmailOtpType[] = ['invite', 'recovery', 'magiclink', 'email', 'signup', 'email_change']

/** Uses the one-time email token (only after the person clicks Continue). */
export async function POST(request: NextRequest) {
  const origin = request.nextUrl.origin
  const form = await request.formData()
  const tokenHash = String(form.get('token_hash') ?? '')
  const type = String(form.get('type') ?? '') as EmailOtpType
  const nextRaw = String(form.get('next') ?? '')
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/candidates'

  if (tokenHash && TYPES.includes(type)) {
    const supabase = await userClient()
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) return NextResponse.redirect(new URL(next, origin), { status: 303 })
  }
  return NextResponse.redirect(new URL('/login?error=link', origin), { status: 303 })
}
