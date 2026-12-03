import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAdmin } from '@/lib/auth/admin'
import { userClient } from '@/lib/supabase/server'
import { Icon } from '@/components/Icon'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: 'Sign in' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentAdmin()) redirect('/candidates')
  const { error } = await searchParams
  const { data } = await (await userClient()).auth.getUser()
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div className="brand" style={{ padding: 0 }}>
          <span className="brand-mark"><Icon name="sparkle" size={16} strokeWidth={2.2} /></span>
          <strong>Call Copilot</strong>
          <span className="brand-badge">AI</span>
        </div>
        <div>
          <h1>Admin sign in</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>For admins and super admins. Candidates sign in from the desktop app.</p>
        </div>
        {error === 'link' && (
          <p className="form-error" role="alert">
            That link has expired or was already used. Use &quot;Forgot password?&quot; below to get a new one, or ask a super admin to invite you again.
          </p>
        )}
        {data.user ? (
          <>
            <p className="form-error" role="alert">{data.user.email} doesn&apos;t have admin access (or it was removed).</p>
            <form action="/auth/signout" method="post"><button className="btn">Sign out</button></form>
          </>
        ) : (
          <LoginForm />
        )}
      </div>
    </main>
  )
}
