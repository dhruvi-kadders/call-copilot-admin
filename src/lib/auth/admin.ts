import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { AppError } from '../errors'
import { rpc, serviceClient } from '../supabase/service'
import { userClient } from '../supabase/server'
import { can, type Permission } from '../permissions'
import type { AdminUser, Profile } from '../types'

/** The signed-in admin, or null. Activates an invited admin on first sign-in. Cached per request. */
export const getCurrentAdmin = cache(async (): Promise<AdminUser | null> => {
  const supabase = await userClient()
  const { data } = await supabase.auth.getUser()
  const authUser = data.user
  if (!authUser) return null
  const { data: profile } = await serviceClient()
    .from('profiles')
    .select('*')
    .eq('auth_user_id', authUser.id)
    .in('role', ['admin', 'super_admin'])
    .maybeSingle<Profile>()
  if (!profile || profile.status === 'revoked') return null
  if (profile.status === 'invited') await rpc('activate_admin', { p_auth_user: authUser.id })
  return {
    id: profile.id,
    authUserId: authUser.id,
    email: profile.email,
    fullName: profile.full_name,
    role: profile.role as AdminUser['role'],
    permissions: profile.permissions ?? []
  }
})

/** For pages: redirects to the login page when not an admin. */
export async function requireAdminPage(): Promise<AdminUser> {
  const admin = await getCurrentAdmin()
  if (!admin) redirect('/login')
  return admin
}

/** For super-admin pages: plain admins are sent back to Candidates. */
export async function requireSuperAdminPage(): Promise<AdminUser> {
  const admin = await requireAdminPage()
  if (admin.role !== 'super_admin') redirect('/candidates')
  return admin
}

/** For server actions and admin route handlers. */
export async function requireAdmin(opts: { superAdmin?: boolean; permission?: Permission } = {}): Promise<AdminUser> {
  const admin = await getCurrentAdmin()
  if (!admin) throw new AppError('unauthenticated', 401, 'Your session has expired. Please sign in again.')
  if (opts.superAdmin && admin.role !== 'super_admin') {
    throw new AppError('not_allowed', 403, 'Only super admins can do that.')
  }
  if (opts.permission && !can(admin, opts.permission)) {
    throw new AppError('not_allowed', 403, "You don't have access to do that. Ask a super admin.")
  }
  return admin
}

/** For pages that need a permission: returns the admin, or null when they lack it (show a notice). */
export async function adminWith(permission: Permission): Promise<{ admin: AdminUser; allowed: boolean }> {
  const admin = await requireAdminPage()
  return { admin, allowed: can(admin, permission) }
}
