export type AppRole = 'super_admin' | 'admin' | 'candidate'
export type ProfileStatus = 'invited' | 'active' | 'revoked'
export type UsageKind = 'live' | 'mock'

export interface Profile {
  id: string
  auth_user_id: string | null
  email: string
  full_name: string
  role: AppRole
  status: ProfileStatus
  device_id: string | null
  created_by: string | null
  created_at: string
  last_active_at: string | null
  permissions?: string[]
}

export interface UsageSession {
  id: string
  user_id: string
  kind: UsageKind
  title: string
  status: 'running' | 'ended'
  started_at: string
  last_heartbeat_at: string
  ended_at: string | null
  ended_by: string | null
  minutes_charged: number
  device_id: string | null
  answer_count: number
  mock_score: number | null
  mock_report: unknown
}

export interface SessionMessage {
  id: number
  usage_session_id: string
  seq: number
  type: 'transcript' | 'answer'
  speaker: string | null
  question: string | null
  text: string
  at: string
}

export interface LedgerRow {
  id: number
  user_id: string
  delta_minutes: number
  kind: 'grant' | 'usage' | 'refund' | 'correction'
  usage_session_id: string | null
  actor_id: string | null
  note: string | null
  created_at: string
}

export interface AppSettings {
  answer_model: string
  fast_model: string
  stt_model: string
  default_voice: string
  transcript_retention_days: number
  min_start_minutes: number
  updated_at: string
}

export interface ProviderKey {
  provider: 'anthropic' | 'deepgram'
  last4: string
  status: 'ok' | 'failing'
  last_checked_at: string | null
  last_error: string | null
  updated_by: string | null
  updated_at: string
}

/** Server-side view of the signed-in admin. */
export interface AdminUser {
  id: string
  authUserId: string
  email: string
  fullName: string
  role: 'admin' | 'super_admin'
  /** Ignored for super admins (they can do everything). */
  permissions: string[]
}
