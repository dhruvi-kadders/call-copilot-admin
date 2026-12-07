'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runAction, type ActionResult } from '@/lib/actions'
import { requireAdmin } from '@/lib/auth/admin'
import { serverEnv } from '@/lib/env'
import { AppError } from '@/lib/errors'
import { ALL_PERMISSIONS, isPermission, withRequirements, type Permission } from '@/lib/permissions'
import { rpc, serviceClient } from '@/lib/supabase/service'

const inviteSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter a name.').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  role: z.enum(['admin', 'super_admin']),
  permissions: z.array(z.string()).optional()
})

function cleanPermissions(list: string[] | undefined): Permission[] {
  return withRequirements((list ?? ALL_PERMISSIONS).filter(isPermission))
}

async function findAuthUserId(email: string): Promise<string | null> {
  const auth = serviceClient().auth.admin
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await auth.listUsers({ page, perPage: 200 })
    if (error) throw new AppError('internal', 500, 'Could not look up the user.')
    const hit = data.users.find((u) => u.email?.toLowerCase() === email)
    if (hit) return hit.id
    if (data.users.length < 200) return null
  }
  return null
}

/** Super admins only: sends a Supabase invite email and records the role. */
export async function inviteAdmin(input: z.input<typeof inviteSchema>): Promise<ActionResult<{ emailed: boolean }>> {
  return runAction(async () => {
    const actor = await requireAdmin({ superAdmin: true })
    const parsed = inviteSchema.safeParse(input)
    if (!parsed.success) throw new AppError('invalid_request', 400, parsed.error.issues[0]?.message ?? 'Invalid input.')
    const v = parsed.data
    const auth = serviceClient().auth.admin
    const { data, error } = await auth.inviteUserByEmail(v.email, {
      redirectTo: `${serverEnv().APP_URL}/auth/set-password`,
      data: { full_name: v.fullName }
    })
    let authUserId = data?.user?.id ?? null
    let emailed = !error
    if (error) {
      // Already has a login (e.g. a removed admin coming back): re-enable it.
      authUserId = await findAuthUserId(v.email)
      if (!authUserId) throw new AppError('invite_failed', 400, 'Could not send the invite. Check the email address.')
      await auth.updateUserById(authUserId, { ban_duration: 'none' })
      emailed = false
    }
    const profileId = await rpc<string>('upsert_admin', { p_actor: actor.id, p_auth_user: authUserId, p_email: v.email, p_full_name: v.fullName, p_role: v.role })
    if (v.role === 'admin') {
      await rpc('set_admin_permissions', { p_actor: actor.id, p_target: profileId, p_permissions: cleanPermissions(v.permissions) })
    }
    revalidatePath('/admins')
    return { emailed }
  })
}

export async function setAdminRole(input: { profileId: string; role: 'admin' | 'super_admin' }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireAdmin({ superAdmin: true })
    const v = z.object({ profileId: z.string().uuid(), role: z.enum(['admin', 'super_admin']) }).parse(input)
    await rpc('set_admin_role', { p_actor: actor.id, p_target: v.profileId, p_role: v.role })
    revalidatePath('/admins')
    return undefined
  })
}

/** Revokes the admin profile and blocks the login. */
export async function removeAdmin(profileId: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireAdmin({ superAdmin: true })
    const authUserId = await rpc<string | null>('remove_admin', { p_actor: actor.id, p_target: z.string().uuid().parse(profileId) })
    if (authUserId) {
      const auth = serviceClient().auth.admin
      await auth.updateUserById(authUserId, { ban_duration: '876000h' })
    }
    revalidatePath('/admins')
    return undefined
  })
}

/** Super admins only: choose what an admin may do. */
export async function setAdminPermissions(input: { profileId: string; permissions: string[] }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireAdmin({ superAdmin: true })
    const profileId = z.string().uuid().parse(input.profileId)
    await rpc('set_admin_permissions', { p_actor: actor.id, p_target: profileId, p_permissions: cleanPermissions(input.permissions) })
    revalidatePath('/admins')
    return undefined
  })
}
