import 'server-only'
import { serverEnv } from '../env'
import { AppError } from '../errors'
import { rpc, serviceClient } from '../supabase/service'
import type { UsageSession } from '../types'
import { verifyAccessToken, type DesktopClaims } from './tokens'

/** Verifies "Authorization: Bearer <access token>" and that the candidate is still active on that device. */
export async function authenticateDesktop(req: Request): Promise<DesktopClaims> {
  const header = req.headers.get('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) throw new AppError('unauthenticated', 401, 'Sign in required.')
  const claims = await verifyAccessToken(serverEnv().APP_JWT_SECRET, token)
  if (!claims) throw new AppError('token_expired', 401, 'Access token expired.')
  const active = await rpc<boolean>('candidate_is_active', { p_user: claims.userId, p_device_id: claims.deviceId })
  if (!active) throw new AppError('revoked', 401, 'Your access has been revoked or moved to another computer.')
  return claims
}

/** AI and speech routes only work while a metered session is running. */
export async function requireRunningSession(userId: string): Promise<UsageSession> {
  const { data } = await serviceClient()
    .from('usage_sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'running')
    .maybeSingle<UsageSession>()
  if (!data) throw new AppError('no_session', 409, 'Start a session first.')
  return data
}
