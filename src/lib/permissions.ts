// What each admin may do. Super admins can always do everything.
// Enforced in the database (SQL functions + RLS); this file drives the UI and early checks.

export const PERMISSIONS = [
  { id: 'add_candidates', label: 'Add candidates', hint: 'Create new candidates and send their first access code.' },
  { id: 'manage_credits', label: 'Give or remove credits', hint: 'Add or remove hours.' },
  { id: 'manage_access', label: 'Manage access', hint: 'Regenerate codes, reset devices, revoke or restore access.' },
  { id: 'view_sessions', label: 'See sessions', hint: 'Session lists, live status, durations and scores.' },
  { id: 'view_transcripts', label: 'Read transcripts', hint: 'Open transcripts and AI answers (each view is logged).' },
  { id: 'manage_api_keys_switch', label: 'Show API keys switch', hint: 'Let a candidate see and edit their own API keys in the desktop app.' }
] as const

export type Permission = (typeof PERMISSIONS)[number]['id']
export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.id)

/** Permissions that only make sense together with another: reading transcripts needs seeing sessions. */
export const REQUIRES: Partial<Record<Permission, Permission>> = { view_transcripts: 'view_sessions' }

/** Drops any permission whose requirement is missing (e.g. transcripts without sessions). */
export function withRequirements(list: readonly Permission[]): Permission[] {
  return list.filter((p) => !REQUIRES[p] || list.includes(REQUIRES[p]!))
}

export function isPermission(v: unknown): v is Permission {
  return typeof v === 'string' && (ALL_PERMISSIONS as string[]).includes(v)
}

/** Super admins can do everything; admins only what they were given. */
export function can(admin: { role: 'admin' | 'super_admin'; permissions: readonly string[] }, perm: Permission): boolean {
  if (admin.role === 'super_admin') return true
  const needs = REQUIRES[perm]
  return admin.permissions.includes(perm) && (!needs || admin.permissions.includes(needs))
}
