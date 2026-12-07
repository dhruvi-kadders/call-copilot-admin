import { describe, expect, it } from 'vitest'
import { ALL_PERMISSIONS, can, isPermission, withRequirements } from '@/lib/permissions'

describe('admin permissions', () => {
  it('super admins can do everything regardless of their list', () => {
    for (const p of ALL_PERMISSIONS) expect(can({ role: 'super_admin', permissions: [] }, p)).toBe(true)
  })
  it('admins can do only what they were given', () => {
    const a = { role: 'admin' as const, permissions: ['manage_credits'] }
    expect(can(a, 'manage_credits')).toBe(true)
    expect(can(a, 'add_candidates')).toBe(false)
    expect(can(a, 'view_transcripts')).toBe(false)
  })
  it('matches the database list', () => {
    expect(ALL_PERMISSIONS).toEqual(['add_candidates', 'manage_credits', 'manage_access', 'view_sessions', 'view_transcripts', 'manage_api_keys_switch'])
    expect(isPermission('fly')).toBe(false)
  })
  it('reading transcripts needs seeing sessions', () => {
    expect(withRequirements(['view_transcripts'])).toEqual([])
    expect(withRequirements(['view_sessions', 'view_transcripts'])).toEqual(['view_sessions', 'view_transcripts'])
    expect(can({ role: 'admin', permissions: ['view_transcripts'] }, 'view_transcripts')).toBe(false)
    expect(can({ role: 'admin', permissions: ['view_sessions', 'view_transcripts'] }, 'view_transcripts')).toBe(true)
  })
})
