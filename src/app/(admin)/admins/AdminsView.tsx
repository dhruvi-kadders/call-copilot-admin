'use client'
import { Pager, usePagination } from '@/components/Pager'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'
import { Dialog } from '@/components/Dialog'
import { ALL_PERMISSIONS, PERMISSIONS, REQUIRES, withRequirements, type Permission } from '@/lib/permissions'
import { inviteAdmin, removeAdmin, setAdminPermissions, setAdminRole } from './actions'
import { RoleMenu, ROLES, type AdminRole } from './RoleMenu'

interface Row {
  id: string
  name: string
  email: string
  role: 'admin' | 'super_admin'
  status: 'invited' | 'active' | 'revoked'
  candidatesAdded: number
  permissions: string[]
  isMe: boolean
}

function PermissionChecks({ value, onChange, disabled }: { value: Permission[]; onChange: (v: Permission[]) => void; disabled?: boolean }) {
  return (
    <div className="perm-grid">
      {PERMISSIONS.map((p) => {
        const on = value.includes(p.id)
        // e.g. "Read transcripts" can only be ticked while "See sessions" is ticked.
        const needs = REQUIRES[p.id]
        const blocked = !!needs && !value.includes(needs)
        const needsLabel = needs ? PERMISSIONS.find((x) => x.id === needs)?.label : undefined
        return (
          <label key={p.id} className={`perm ${on ? 'on' : ''} ${blocked ? 'blocked' : ''}`} title={blocked ? `Turn on "${needsLabel}" first` : undefined}>
            <input
              type="checkbox"
              checked={on}
              disabled={disabled || blocked}
              // Unticking a permission also unticks the ones that depend on it.
              onChange={() => onChange(withRequirements(on ? value.filter((x) => x !== p.id) : [...value, p.id]))}
            />
            <span>
              <strong>{p.label}</strong>
              <small>{blocked ? `Needs "${needsLabel}".` : p.hint}</small>
            </span>
          </label>
        )
      })}
    </div>
  )
}

function accessSummary(r: Row): string {
  if (r.role === 'super_admin') return 'Full access'
  const n = PERMISSIONS.filter((p) => r.permissions.includes(p.id)).length
  if (n === PERMISSIONS.length) return 'All permissions'
  if (n === 0) return 'No permissions'
  return PERMISSIONS.filter((p) => r.permissions.includes(p.id))
    .map((p) => p.label)
    .join(', ')
}

export function AdminsView({ rows }: { rows: Row[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showRevoked, setShowRevoked] = useState(false)
  const [inviteRole, setInviteRole] = useState<'admin' | 'super_admin'>('admin')
  const [invitePerms, setInvitePerms] = useState<Permission[]>([...ALL_PERMISSIONS])
  const [editing, setEditing] = useState<Row | null>(null)
  const [editPerms, setEditPerms] = useState<Permission[]>([])
  const [editError, setEditError] = useState<string | null>(null)
  const [roleChange, setRoleChange] = useState<{ row: Row; role: AdminRole } | null>(null)
  const [roleError, setRoleError] = useState<string | null>(null)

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
        role: inviteRole,
        permissions: invitePerms
      })
      if (!r.ok) return setError(r.error)
      form.reset()
      setInvitePerms([...ALL_PERMISSIONS])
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

  function openEdit(r: Row) {
    setEditing(r)
    setEditError(null)
    setEditPerms(withRequirements(PERMISSIONS.map((p) => p.id).filter((id) => r.permissions.includes(id))))
  }

  function saveEdit() {
    if (!editing) return
    start(async () => {
      const r = await setAdminPermissions({ profileId: editing.id, permissions: editPerms })
      if (!r.ok) return setEditError(r.error)
      setEditing(null)
      setNotice(`Access updated for ${editing.name}.`)
      router.refresh()
    })
  }

  function confirmRole() {
    if (!roleChange) return
    const { row, role } = roleChange
    setRoleError(null)
    start(async () => {
      const r = await setAdminRole({ profileId: row.id, role })
      if (!r.ok) return setRoleError(r.error)
      setRoleChange(null)
      setError(null)
      setNotice(`Role changed: ${row.name} is now ${role === 'super_admin' ? 'a super admin' : 'an admin'}.`)
      router.refresh()
    })
  }

  const visible = rows.filter((r) => showRevoked || r.status !== 'revoked')
  const { pageItems, reset, pager } = usePagination(visible)
  return (
    <>
      <section className="card">
        <div className="card-head"><h2>Invite an admin</h2></div>
        <form onSubmit={onInvite} className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, alignItems: 'end' }}>
            <label className="field"><span>Name</span><input className="input" name="fullName" required maxLength={120} /></label>
            <label className="field"><span>Email</span><input className="input" name="email" type="email" required /></label>
            <label className="field">
              <span>Role</span>
              <select className="select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value === 'super_admin' ? 'super_admin' : 'admin')}>
                <option value="admin">Admin</option>
                <option value="super_admin">Super admin</option>
              </select>
            </label>
          </div>
          {inviteRole === 'admin' ? (
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 550, marginBottom: 8 }}>What this admin can do</legend>
              <PermissionChecks value={invitePerms} onChange={setInvitePerms} />
            </fieldset>
          ) : (
            <p className="muted" style={{ margin: 0 }}>Super admins can do everything, including managing admins, API keys and Settings.</p>
          )}
          <div><button className="btn btn-primary btn-lg" disabled={pending}>{pending ? 'Sending…' : 'Send invite'}</button></div>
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
            <input type="checkbox" checked={showRevoked} onChange={(e) => (setShowRevoked(e.target.checked), reset())} /> Show removed
          </label>
        </div>
        <div className="table-wrap">
          <table className="table team-table">
            <colgroup>
              <col style={{ width: '24%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '21%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '21%' }} />
            </colgroup>
            <thead><tr><th>Admin</th><th>Role</th><th>Access</th><th>Status</th><th>Candidates</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {pageItems.map((r) => (
                <tr key={r.id} className={r.status === 'revoked' ? 'row-removed' : undefined}>
                  <td><div className="cell-2"><span>{r.name}{r.isMe ? ' (you)' : ''}</span><span>{r.email}</span></div></td>
                  <td>
                    {r.isMe || r.status === 'revoked' ? (
                      <span className={`chip plain ${r.role === 'super_admin' ? 'chip-purple' : 'chip-blue'}`}>{r.role === 'super_admin' ? 'Super admin' : 'Admin'}</span>
                    ) : (
                      <RoleMenu value={r.role} disabled={pending} onPick={(role) => (setRoleError(null), setRoleChange({ row: r, role }))} />
                    )}
                  </td>
                  <td className={`access-cell ${r.role === 'super_admin' ? 'muted' : ''}`}>{accessSummary(r)}</td>
                  <td><span className={`chip ${r.status === 'active' ? 'chip-green' : r.status === 'invited' ? 'chip-blue' : 'chip-gray'}`}>{r.status === 'active' ? 'Active' : r.status === 'invited' ? 'Invited' : 'Removed'}</span></td>
                  <td className="num">{r.candidatesAdded}</td>
                  <td className="actions-cell">
                    {!r.isMe && r.status !== 'revoked' && (
                      <div className="row-actions">
                        {r.role === 'admin' && <button className="btn btn-sm" disabled={pending} onClick={() => openEdit(r)}>Edit access</button>}
                        <button
                          className="btn btn-sm btn-danger"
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
        <Pager {...pager} label="Team pages" />
      </section>

      <Dialog
        open={!!roleChange}
        onClose={() => setRoleChange(null)}
        title={roleChange ? `Make ${roleChange.row.name} ${roleChange.role === 'super_admin' ? 'a super admin' : 'an admin'}?` : 'Change role'}
      >
        {roleChange && (
          <>
            <div className="dialog-body">
              <p style={{ margin: 0 }}>
                {roleChange.role === 'super_admin'
                  ? 'They will get full access: every candidate action, transcripts, managing admins, API keys and Settings.'
                  : `They will lose super admin rights and keep only these permissions: ${
                      roleChange.row.permissions.length ? accessSummary({ ...roleChange.row, role: 'admin' }) : 'none'
                    }. You can change them with Edit access.`}
              </p>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                {ROLES.find((x) => x.id === roleChange.row.role)?.label} → {ROLES.find((x) => x.id === roleChange.role)?.label}. This is recorded in the audit log.
              </p>
              {roleError && <p className="form-error" role="alert">{roleError}</p>}
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setRoleChange(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={pending} onClick={confirmRole}>{pending ? 'Changing…' : 'Change role'}</button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing ? `Access for ${editing.name}` : 'Access'} description="Changes apply the next time they load a page." width={640}>
        <div className="dialog-body">
          <PermissionChecks value={editPerms} onChange={setEditPerms} disabled={pending} />
          {editError && <p className="form-error" role="alert">{editError}</p>}
        </div>
        <div className="dialog-foot" style={{ justifyContent: 'space-between' }}>
          <div className="actions">
            <button className="btn btn-ghost" onClick={() => setEditPerms([...ALL_PERMISSIONS])}>Select all</button>
            <button className="btn btn-ghost" onClick={() => setEditPerms([])}>Clear all</button>
          </div>
          <div className="actions">
            <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={pending} onClick={saveEdit}>{pending ? 'Saving…' : 'Save access'}</button>
          </div>
        </div>
      </Dialog>
    </>
  )
}
