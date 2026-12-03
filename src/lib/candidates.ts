export interface CandidateOverview {
  id: string
  email: string
  full_name: string
  status: 'invited' | 'active' | 'revoked'
  device_id: string | null
  created_at: string
  last_active_at: string | null
  created_by: string | null
  minutes_left: number
  minutes_used: number
  is_live: boolean
  allow_own_keys: boolean
}

export type CandidateState = 'Live' | 'Active' | 'Not signed in' | 'Out of credits' | 'Revoked'
export const CANDIDATE_STATES: CandidateState[] = ['Live', 'Active', 'Not signed in', 'Out of credits', 'Revoked']

export function candidateState(c: Pick<CandidateOverview, 'status' | 'is_live' | 'minutes_left'>): CandidateState {
  if (c.status === 'revoked') return 'Revoked'
  if (c.is_live) return 'Live'
  if (c.status === 'invited') return 'Not signed in'
  if (c.minutes_left <= 0) return 'Out of credits'
  return 'Active'
}

export const STATE_TONE: Record<CandidateState, 'red' | 'green' | 'blue' | 'orange' | 'gray'> = {
  Live: 'red',
  Active: 'green',
  'Not signed in': 'blue',
  'Out of credits': 'orange',
  Revoked: 'gray'
}
