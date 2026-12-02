'use client'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { inviteAdmin, removeAdmin, setAdminRole } from './actions'

interface Row {
  id: string
  name: string
  email: string
  role: 'admin' | 'super_admin'
  status: 'invited' | 'active' | 'revoked'
  candidatesAdded: number
  isMe: boolean
}

export function AdminsView({ rows }: { rows: Row[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showRevoked, setShowRevoked] = useState(false)

  function onInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    setError(null)
    setNotice(null)
    start(async () => {
      const r = await inviteAdmin({
        fullName: String(f.get('fullName') ?? ''),
        email: String(f.get('email') ?? ''),
        role: f.get('role') === 'super_admin' ? 'super_admin' : 'admin'
      })
      if (!r.ok) return setError(r.error)
      form.reset()
      setNotice(r.data.emailed ? 'Invite sent. They choose a password from the email.' : 'Access restored. They can sign in with their existing password (or use "Forgot password").')
      router.refresh()
    })
  }

  function act(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null)
    setNotice(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) setError(r.error ?? 'Failed')
      router.refresh()
    })
  }

  const visible = rows.filter((r) => showRevoked || r.status !== 'revoked')
  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Invite an admin</h2></div>
        <form onSubmit={onInvite} className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, alignItems: 'end' }}>
          <label className="field"><span>Name</span><input className="input" name="fullName" required maxLength={120} /></label>
          <label className="field"><span>Email</span><input className="input" name="email" type="email" required /></label>
          <label className="field">
            <span>Role</span>
            <select className="select" name="role" defaultValue="admin">
              <option value="admin">Admin</option>
              <option value="super_admin">Super admin</option>
            </select>
          </label>
          <button className="btn btn-primary btn-lg" disabled={pending}>{pending ? 'Sending…' : 'Send invite'}</button>
        </form>
        {(error || notice) && (
          <div style={{ padding: '0 20px 20px' }}>
            {error && <p className="form-error" role="alert">{error}</p>}
            {notice && <p className="form-ok" role="status">{notice}</p>}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Team</h2>
          <label className="check" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={showRevoked} onChange={(e) => setShowRevoked(e.target.checked)} /> Show removed
          </label>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Admin</th><th>Role</th><th>Status</th><th>Candidates added</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td><div className="cell-2"><span>{r.name}{r.isMe ? ' (you)' : ''}</span><span>{r.email}</span></div></td>
                  <td><span className={`chip plain ${r.role === 'super_admin' ? 'chip-purple' : 'chip-blue'}`}>{r.role === 'super_admin' ? 'Super admin' : 'Admin'}</span></td>
                  <td><span className={`chip ${r.status === 'active' ? 'chip-green' : r.status === 'invited' ? 'chip-blue' : 'chip-gray'}`}>{r.status === 'active' ? 'Active' : r.status === 'invited' ? 'Invited' : 'Removed'}</span></td>
                  <td className="num">{r.candidatesAdded}</td>
                  <td style={{ textAlign: 'right' }}>
                    {!r.isMe && r.status !== 'revoked' && (
                      <div className="actions" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn" disabled={pending} onClick={() => act(() => setAdminRole({ profileId: r.id, role: r.role === 'super_admin' ? 'admin' : 'super_admin' }))}>
                          {r.role === 'super_admin' ? 'Make admin' : 'Make super admin'}
                        </button>
                        <button
                          className="btn btn-danger"
                          disabled={pending}
                          onClick={() => {
                            if (window.confirm(`Remove ${r.name}? They will no longer be able to sign in.`)) act(() => removeAdmin(r.id))
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
