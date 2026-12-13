'use server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { runAction, type ActionResult } from '@/lib/actions'
import { requireAdmin } from '@/lib/auth/admin'
import { codeExpiry, generateAccessCode, hashAccessCode } from '@/lib/desktop/crypto'
import { notifyCandidate } from '@/lib/desktop/realtime'
import { sendAccessCodeEmail } from '@/lib/email'
import { serverEnv } from '@/lib/env'
import { AppError } from '@/lib/errors'
import { hoursLabel } from '@/lib/format'
import { rpc, serviceClient } from '@/lib/supabase/service'
import { removeCandidatePdfs } from '@/lib/desktop/sync'

const id = z.string().uuid()
const minutesFromHours = z.coerce.number().min(-10_000).max(10_000).transform((h) => Math.round(h * 60))

function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value)
  if (!r.success) throw new AppError('invalid_request', 400, r.error.issues[0]?.message ?? 'Invalid input.')
  return r.data
}

export interface CodeResult {
  candidateId: string
  name: string
  email: string
  code: string
  emailed: boolean
  /** Why the email wasn't sent (shown to the admin). */
  emailError: string | null
  minutes: number
}

const createSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter a name.').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email.'),
  hours: z.coerce.number().min(0, 'Hours cannot be negative.').max(1000, 'That is a lot of hours.')
})

export async function createCandidate(input: z.input<typeof createSchema>): Promise<ActionResult<CodeResult>> {
  return runAction(async () => {
    const admin = await requireAdmin({ permission: 'add_candidates' })
    const v = parse(createSchema, input)
    const minutes = Math.round(v.hours * 60)
    const code = generateAccessCode()
    const candidateId = await rpc<string>('create_candidate', {
      p_actor: admin.id,
      p_full_name: v.fullName,
      p_email: v.email,
      p_minutes: minutes,
      p_code_hash: hashAccessCode(serverEnv().APP_JWT_SECRET, code),
      p_code_expires: codeExpiry().toISOString()
    })
    const mail = await sendAccessCodeEmail(v.email, v.fullName, code, hoursLabel(minutes), true)
    revalidatePath('/candidates')
    return { candidateId, name: v.fullName, email: v.email, code, emailed: mail.sent, emailError: mail.sent ? null : mail.reason, minutes }
  })
}

export async function adjustHours(input: { candidateId: string; hours: number; note?: string }): Promise<ActionResult<{ minutesLeft: number }>> {
  return runAction(async () => {
    const admin = await requireAdmin({ permission: 'manage_credits' })
    const candidateId = parse(id, input.candidateId)
    const delta = parse(minutesFromHours, input.hours)
    if (delta === 0) throw new AppError('invalid_minutes', 400, 'Enter a number of hours.')
    const note = parse(z.string().max(300).optional(), input.note)
    const minutesLeft = await rpc<number>('adjust_minutes', { p_actor: admin.id, p_user: candidateId, p_delta: delta, p_note: note ?? null })
    await notifyCandidate(candidateId, 'hours')
    revalidatePath(`/candidates/${candidateId}`)
    revalidatePath('/candidates')
    return { minutesLeft }
  })
}

export async function regenerateCode(input: { candidateId: string }): Promise<ActionResult<CodeResult>> {
  return runAction(async () => {
    const admin = await requireAdmin({ permission: 'manage_access' })
    const candidateId = parse(id, input.candidateId)
    const code = generateAccessCode()
    await rpc('regenerate_code', {
      p_actor: admin.id,
      p_user: candidateId,
      p_code_hash: hashAccessCode(serverEnv().APP_JWT_SECRET, code),
      p_code_expires: codeExpiry().toISOString()
    })
    await notifyCandidate(candidateId, 'regenerated')
    const { data: c } = await serviceClient().from('candidate_overview').select('full_name, email, minutes_left').eq('id', candidateId).single()
    const mail = c
      ? await sendAccessCodeEmail(c.email, c.full_name, code, hoursLabel(c.minutes_left), false)
      : ({ sent: false, reason: 'Candidate not found.' } as const)
    revalidatePath(`/candidates/${candidateId}`)
    revalidatePath('/candidates')
    return {
      candidateId,
      name: c?.full_name ?? '',
      email: c?.email ?? '',
      code,
      emailed: mail.sent,
      emailError: mail.sent ? null : mail.reason,
      minutes: c?.minutes_left ?? 0
    }
  })
}

/** Shows or hides the API keys section in this candidate's desktop app. */
export async function setOwnKeys(input: { candidateId: string; allow: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin({ permission: 'manage_api_keys_switch' })
    const candidateId = parse(id, input.candidateId)
    await rpc('set_allow_own_keys', { p_actor: admin.id, p_user: candidateId, p_allow: input.allow === true })
    await notifyCandidate(candidateId, 'own_keys')
    revalidatePath(`/candidates/${candidateId}`)
    return undefined
  })
}

export async function revokeCandidate(candidateId: string): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin({ permission: 'manage_access' })
    await rpc('revoke_candidate', { p_actor: admin.id, p_user: parse(id, candidateId) })
    await notifyCandidate(candidateId, 'revoked')
    revalidatePath(`/candidates/${candidateId}`)
    revalidatePath('/candidates')
    return undefined
  })
}

/** Permanently deletes a candidate and all their data. Super admins only; the email must be typed to confirm. */
export async function deleteCandidate(input: { candidateId: string; confirmEmail: string }): Promise<ActionResult> {
  return runAction(async () => {
    const admin = await requireAdmin({ superAdmin: true })
    const candidateId = parse(id, input.candidateId)
    const confirmEmail = parse(z.string().trim().toLowerCase(), input.confirmEmail)
    const db = serviceClient()
    const { data: c } = await db.from('profiles').select('email').eq('id', candidateId).eq('role', 'candidate').maybeSingle()
    if (!c) throw new AppError('candidate_not_found', 404, 'Candidate not found.')
    if (confirmEmail !== c.email) throw new AppError('invalid_request', 400, 'The email does not match this candidate.')
    // Sign the candidate out on their computer first, then clear the stored PDFs, then the records.
    await notifyCandidate(candidateId, 'revoked')
    await removeCandidatePdfs(candidateId)
    await rpc('delete_candidate', { p_actor: admin.id, p_user: candidateId })
    revalidatePath('/candidates')
    return undefined
  })
}
