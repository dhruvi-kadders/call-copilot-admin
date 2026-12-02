import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { userClient } from '@/lib/supabase/server'
import { SetPasswordForm } from './SetPasswordForm'

export const metadata: Metadata = { title: 'Set password' }

export default async function SetPasswordPage() {
  const { data } = await (await userClient()).auth.getUser()
  if (!data.user) redirect('/login')
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <div>
          <h1>Choose a password</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>For {data.user.email}. At least 10 characters.</p>
        </div>
        <SetPasswordForm />
      </div>
    </main>
  )
}
