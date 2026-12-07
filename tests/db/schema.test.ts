/**
 * Database tests for the migration, run against a real Postgres.
 * Set TEST_DATABASE_URL (a server where we may create/drop databases), e.g.
 *   TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db
 * Skipped when TEST_DATABASE_URL is not set.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const URL_ = process.env.TEST_DATABASE_URL
const root = join(import.meta.dirname, '..', '..')
const DB = 'cc_schema_test'

let db: pg.Client

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[]
}
async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const rows = await q<T>(sql, params)
  return rows[0] as T
}
async function fails(sql: string, params: unknown[], message: string): Promise<void> {
  await db.query('savepoint t')
  try {
    await db.query(sql, params)
    throw new Error(`expected "${message}"`)
  } catch (e) {
    expect((e as Error).message).toContain(message)
  } finally {
    await db.query('rollback to savepoint t')
  }
}

const SUPER_AUTH = '00000000-0000-0000-0000-00000000a001'
const ADMIN_AUTH = '00000000-0000-0000-0000-00000000a002'
let superId: string
let adminId: string

async function seedAdmins(): Promise<void> {
  superId = (await one<{ id: string }>(
    `insert into profiles (auth_user_id, email, full_name, role, status) values ($1, 'boss@x.com', 'Boss', 'super_admin', 'active') returning id`,
    [SUPER_AUTH]
  )).id
  adminId = (await one<{ id: string }>(
    `insert into profiles (auth_user_id, email, full_name, role, status) values ($1, 'admin@x.com', 'Ada', 'admin', 'active') returning id`,
    [ADMIN_AUTH]
  )).id
}

async function newCandidate(minutes = 120, code = 'hash-' + Math.random()): Promise<string> {
  return (await one<{ id: string }>(
    `select create_candidate($1, 'Priya', $2, $3, $4, now() + interval '7 days') as id`,
    [adminId, `p${Math.random().toString(36).slice(2)}@x.com`, minutes, code]
  )).id
}

describe.skipIf(!URL_)('database schema', () => {
  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: URL_ })
    await admin.connect()
    await admin.query(`drop database if exists ${DB} with (force)`)
    await admin.query(`create database ${DB}`)
    await admin.end()
    const u = new URL(URL_ as string)
    u.pathname = '/' + DB
    db = new pg.Client({ connectionString: u.toString() })
    await db.connect()
    await db.query(readFileSync(join(root, 'tests/db/supabase-stubs.sql'), 'utf8'))
    const dir = join(root, 'supabase/migrations')
    for (const f of readdirSync(dir).sort()) await db.query(readFileSync(join(dir, f), 'utf8'))
  })
  afterAll(async () => {
    await db?.end()
  })
  beforeEach(async () => {
    await db.query('begin')
    await seedAdmins()
    return async () => {
      await db.query('rollback')
    }
  })

  it('creates a candidate with balance, ledger grant, code and audit entry', async () => {
    const id = await newCandidate(180)
    expect((await one<{ minutes: number }>('select minutes from balances where user_id = $1', [id])).minutes).toBe(180)
    expect(await q('select kind, delta_minutes from credit_ledger where user_id = $1', [id])).toEqual([{ kind: 'grant', delta_minutes: 180 }])
    expect((await one<{ n: number }>('select count(*)::int n from access_codes where user_id = $1', [id])).n).toBe(1)
    expect((await one<{ action: string }>('select action from audit_log where target_user_id = $1', [id])).action).toBe('candidate.create')
  })

  it('rejects duplicate candidate emails and non-admin actors', async () => {
    await q(`select create_candidate($1, 'A', 'dup@x.com', 60, 'h1', now() + interval '1 day')`, [adminId])
    await fails(`select create_candidate($1, 'B', 'DUP@x.com', 60, 'h2', now() + interval '1 day')`, [adminId], 'email_taken')
    const cand = await newCandidate()
    await fails(`select create_candidate($1, 'C', 'c@x.com', 60, 'h3', now() + interval '1 day')`, [cand], 'not_allowed')
  })

  it('adds and removes hours but never below zero', async () => {
    const id = await newCandidate(60)
    expect((await one<{ m: number }>('select adjust_minutes($1, $2, 120, $3) m', [adminId, id, 'top up'])).m).toBe(180)
    expect((await one<{ m: number }>('select adjust_minutes($1, $2, -30, null) m', [adminId, id])).m).toBe(150)
    await fails('select adjust_minutes($1, $2, -151, null)', [adminId, id], 'insufficient_minutes')
  })

  it('redeems a code once, binds the device, and rotates refresh tokens', async () => {
    const id = await newCandidate(60, 'code-1')
    expect((await one<{ u: string }>(`select redeem_code('code-1', 'dev-A', 'r1') u`)).u).toBe(id)
    await fails(`select redeem_code('code-1', 'dev-A', 'r2')`, [], 'invalid_code')
    expect((await one<{ u: string }>(`select rotate_refresh('r1', 'r2', 'dev-A') u`)).u).toBe(id)
    await fails(`select rotate_refresh('r1', 'r3', 'dev-A')`, [], 'invalid_refresh')
    await fails(`select rotate_refresh('r2', 'r3', 'dev-B')`, [], 'invalid_refresh')
    expect((await one<{ ok: boolean }>(`select candidate_is_active($1, 'dev-A') ok`, [id])).ok).toBe(true)
  })

  it('rejects expired codes and codes for revoked candidates; regenerate unbinds the device', async () => {
    const id = await newCandidate(60, 'code-x')
    await q(`update access_codes set expires_at = now() - interval '1 second' where code_hash = 'code-x'`)
    await fails(`select redeem_code('code-x', 'dev-A', 'r1')`, [], 'invalid_code')
    await q(`select regenerate_code($1, $2, 'code-y', now() + interval '1 day')`, [adminId, id])
    await q(`select redeem_code('code-y', 'dev-A', 'r1')`)
    await q(`select regenerate_code($1, $2, 'code-z', now() + interval '1 day')`, [adminId, id])
    await fails(`select rotate_refresh('r1', 'r9', 'dev-A')`, [], 'invalid_refresh')
    expect((await one<{ u: string }>(`select redeem_code('code-z', 'dev-B', 'r2') u`)).u).toBe(id)
    await q('select revoke_candidate($1, $2)', [adminId, id])
    expect((await one<{ ok: boolean }>(`select candidate_is_active($1, 'dev-B') ok`, [id])).ok).toBe(false)
  })

  it('meters a session per minute, refuses a second session and ends at zero', async () => {
    const id = await newCandidate(8, 'c-m')
    await q(`select redeem_code('c-m', 'dev', 'r')`)
    const start = await one<{ usage_id: string; minutes_left: number }>(`select * from start_usage($1, 'live', 'Acme', 'dev')`, [id])
    expect(start.minutes_left).toBe(7)
    await fails(`select * from start_usage($1, 'mock', 'x', 'dev')`, [id], 'session_running')

    // A heartbeat right away charges nothing (no double charge on retries).
    let hb = await one<{ status: string; minutes_left: number }>('select * from heartbeat_usage($1, $2)', [id, start.usage_id])
    expect(hb).toMatchObject({ status: 'running', minutes_left: 7 })

    // Two minutes pass.
    await q(`update usage_sessions set last_charge_at = now() - interval '120 seconds' where id = $1`, [start.usage_id])
    hb = await one('select * from heartbeat_usage($1, $2)', [id, start.usage_id])
    expect(hb).toMatchObject({ status: 'running', minutes_left: 5 })

    // A long gap charges at most 3 minutes per heartbeat, and stops at zero.
    for (let i = 0; i < 2; i++) {
      await q(`update usage_sessions set last_charge_at = now() - interval '10 minutes' where id = $1`, [start.usage_id])
      hb = await one('select * from heartbeat_usage($1, $2)', [id, start.usage_id])
    }
    expect(hb).toMatchObject({ status: 'ended', minutes_left: 0, ended_by: 'credits' })
    const s = await one<{ minutes_charged: number; status: string }>('select minutes_charged, status from usage_sessions where id = $1', [start.usage_id])
    expect(s).toEqual({ minutes_charged: 8, status: 'ended' })
    // Ledger stays consistent with the balance.
    expect((await one<{ sum: number }>('select sum(delta_minutes)::int sum from credit_ledger where user_id = $1', [id])).sum).toBe(0)
  })

  it('needs the minimum balance to start, and end_usage writes one usage ledger row', async () => {
    const id = await newCandidate(5, 'c-low')
    await q(`select redeem_code('c-low', 'dev', 'r')`)
    await fails(`select * from start_usage($1, 'live', '', 'dev')`, [id], 'insufficient_minutes')
    await q('select adjust_minutes($1, $2, 55, null)', [adminId, id])
    const s = await one<{ usage_id: string }>(`select * from start_usage($1, 'mock', 'Mock', 'dev')`, [id])
    expect((await one<{ m: number }>(`select end_usage($1, $2, 3, 78, '{"overall":78}') m`, [id, s.usage_id])).m).toBe(59)
    expect((await one<{ m: number }>(`select end_usage($1, $2) m`, [id, s.usage_id])).m).toBe(59) // idempotent
    expect(await q(`select kind, delta_minutes from credit_ledger where user_id = $1 and kind = 'usage'`, [id])).toEqual([{ kind: 'usage', delta_minutes: -1 }])
    expect(await one('select mock_score, answer_count from usage_sessions where id = $1', [s.usage_id])).toEqual({ mock_score: 78, answer_count: 3 })
  })

  it('closes sessions that stop heartbeating', async () => {
    const id = await newCandidate(60, 'c-st')
    await q(`select redeem_code('c-st', 'dev', 'r')`)
    const s = await one<{ usage_id: string }>(`select * from start_usage($1, 'live', '', 'dev')`, [id])
    await q(`update usage_sessions set last_heartbeat_at = now() - interval '4 minutes' where id = $1`, [s.usage_id])
    expect((await one<{ n: number }>('select close_stale_sessions() n')).n).toBe(1)
    expect((await one<{ ended_by: string }>('select ended_by from usage_sessions where id = $1', [s.usage_id])).ended_by).toBe('timeout')
  })

  it('appends transcript messages idempotently', async () => {
    const id = await newCandidate(60, 'c-msg')
    await q(`select redeem_code('c-msg', 'dev', 'r')`)
    const s = await one<{ usage_id: string }>(`select * from start_usage($1, 'live', '', 'dev')`, [id])
    const batch = JSON.stringify([
      { seq: 1, type: 'transcript', speaker: 'them', text: 'Tell me about yourself', at: new Date().toISOString() },
      { seq: 2, type: 'answer', question: 'Tell me about yourself', text: 'I am…', at: new Date().toISOString() }
    ])
    expect((await one<{ n: number }>('select append_messages($1, $2, $3::jsonb) n', [id, s.usage_id, batch])).n).toBe(2)
    expect((await one<{ n: number }>('select append_messages($1, $2, $3::jsonb) n', [id, s.usage_id, batch])).n).toBe(0)
    expect((await one<{ answer_count: number }>('select answer_count from usage_sessions where id = $1', [s.usage_id])).answer_count).toBe(1)
    const other = await newCandidate(60)
    await fails('select append_messages($1, $2, $3::jsonb)', [other, s.usage_id, batch], 'usage_not_found')
  })

  it('protects the last super admin and self-changes', async () => {
    await fails(`select set_admin_role($1, $1, 'admin')`, [superId], 'cannot_change_self')
    await fails(`select set_admin_role($1, $2, 'super_admin')`, [adminId, superId], 'not_allowed')
    await q(`select set_admin_role($1, $2, 'super_admin')`, [superId, adminId])
    await q(`select set_admin_role($1, $2, 'admin')`, [adminId, superId])
    await fails(`select remove_admin($1, $2)`, [superId, adminId], 'not_allowed') // superId is now a plain admin
    await fails(`select set_admin_role($1, $2, 'admin')`, [adminId, adminId], 'cannot_change_self')
  })

  it('stores API keys in Vault and exposes only last4 to super admins', async () => {
    await fails(`select set_provider_key($1, 'anthropic', 'sk-ant-xxxxxxxxxxxxxxxx1234')`, [adminId], 'not_allowed')
    await q(`select set_provider_key($1, 'anthropic', 'sk-ant-xxxxxxxxxxxxxxxx1234')`, [superId])
    await q(`select set_provider_key($1, 'anthropic', 'sk-ant-yyyyyyyyyyyyyyyy5678')`, [superId])
    expect((await one<{ k: string }>(`select get_provider_key('anthropic') k`)).k).toBe('sk-ant-yyyyyyyyyyyyyyyy5678')
    expect((await one<{ last4: string }>(`select last4 from provider_keys where provider = 'anthropic'`)).last4).toBe('5678')
    expect((await one<{ n: number }>('select count(*)::int n from vault.secrets')).n).toBe(1)
  })

  it('lets admins switch the own-API-keys option per candidate', async () => {
    const id = await newCandidate()
    expect((await one<{ a: boolean }>('select allow_own_keys a from profiles where id = $1', [id])).a).toBe(false)
    await q('select set_allow_own_keys($1, $2, true)', [adminId, id])
    expect((await one<{ a: boolean }>('select allow_own_keys a from candidate_overview where id = $1', [id])).a).toBe(true)
    expect((await one<{ action: string }>(`select action from audit_log where target_user_id = $1 order by id desc limit 1`, [id])).action).toBe('candidate.own_keys_on')
    await fails('select set_allow_own_keys($1, $2, true)', [id, id], 'not_allowed')
    await fails('select set_allow_own_keys($1, $2, true)', [adminId, superId], 'candidate_not_found')
  })

  it('enforces per-admin permissions; super admins can always do everything', async () => {
    const id = await newCandidate(60)
    await q(`select set_admin_permissions($1, $2, array['view_sessions'])`, [superId, adminId])
    await fails(`select create_candidate($1, 'X', 'x@x.com', 60, 'hx', now() + interval '1 day')`, [adminId], 'not_allowed')
    await fails('select adjust_minutes($1, $2, 60, null)', [adminId, id], 'not_allowed')
    await fails(`select regenerate_code($1, $2, 'h9', now() + interval '1 day')`, [adminId, id], 'not_allowed')
    await fails('select reset_device($1, $2)', [adminId, id], 'not_allowed')
    await fails('select revoke_candidate($1, $2)', [adminId, id], 'not_allowed')
    await fails('select set_allow_own_keys($1, $2, true)', [adminId, id], 'not_allowed')
    await fails('select log_transcript_view($1, gen_random_uuid())', [adminId], 'not_allowed')
    // Super admins ignore the list
    await q(`select set_admin_permissions($1, $2, array[]::text[])`, [superId, superId])
    expect((await one<{ m: number }>('select adjust_minutes($1, $2, 60, null) m', [superId, id])).m).toBe(120)
    // Grant one back
    await q(`select set_admin_permissions($1, $2, array['manage_credits', 'manage_credits'])`, [superId, adminId])
    expect((await one<{ p: string[] }>('select permissions p from profiles where id = $1', [adminId])).p).toEqual(['manage_credits'])
    expect((await one<{ m: number }>('select adjust_minutes($1, $2, -30, null) m', [adminId, id])).m).toBe(90)
    await fails(`select set_admin_permissions($1, $2, array['fly'])`, [superId, adminId], 'invalid_permission')
    await fails(`select set_admin_permissions($1, $2, array['manage_credits'])`, [adminId, superId], 'not_allowed')
  })

  it('new admins get every permission by default', async () => {
    expect((await one<{ p: string[] }>('select permissions p from profiles where id = $1', [adminId])).p).toEqual([
      'add_candidates', 'manage_credits', 'manage_access', 'view_sessions', 'view_transcripts', 'manage_api_keys_switch'
    ])
  })

  describe('row level security', () => {
    async function as<T>(authUser: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
      await db.query('savepoint rls')
      try {
        await db.query('set local role authenticated')
        await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [authUser ?? ''])
        return (await db.query(sql, params)).rows as T[]
      } finally {
        await db.query('rollback to savepoint rls')
      }
    }

    it('lets admins read candidates but not keys, settings or audit', async () => {
      const id = await newCandidate()
      await q(`select set_provider_key($1, 'deepgram', 'dg-xxxxxxxxxxxxxxxxxxxx9999')`, [superId])
      expect((await as(ADMIN_AUTH, 'select id from profiles where id = $1', [id])).length).toBe(1)
      expect((await as(ADMIN_AUTH, 'select * from provider_keys')).length).toBe(0)
      expect((await as(ADMIN_AUTH, 'select * from app_settings')).length).toBe(0)
      expect((await as(ADMIN_AUTH, 'select * from audit_log')).length).toBe(0)
      expect((await as(SUPER_AUTH, 'select * from provider_keys')).length).toBe(1)
      expect((await as(SUPER_AUTH, 'select * from app_settings')).length).toBe(1)
    })

    it('serves the candidate overview through RLS with live and used hours', async () => {
      const id = await newCandidate(60, 'c-ov')
      await q(`select redeem_code('c-ov', 'dev', 'r')`)
      await q(`select * from start_usage($1, 'live', '', 'dev')`, [id])
      const rows = await as<{ minutes_left: number; minutes_used: number; is_live: boolean }>(ADMIN_AUTH, 'select * from candidate_overview where id = $1', [id])
      expect(rows[0]).toMatchObject({ minutes_left: 59, minutes_used: 1, is_live: true })
      expect((await as('00000000-0000-0000-0000-00000000ffff', 'select * from candidate_overview')).length).toBe(0)
    })

    it('hides transcripts from admins without the view_transcripts permission', async () => {
      const id = await newCandidate(60, 'c-tr')
      await q(`select redeem_code('c-tr', 'dev', 'r')`)
      const s = await one<{ usage_id: string }>(`select * from start_usage($1, 'live', '', 'dev')`, [id])
      await q(`select append_messages($1, $2, '[{"seq":1,"type":"transcript","speaker":"them","text":"Hi","at":"2026-12-03T10:00:00Z"}]'::jsonb)`, [id, s.usage_id])
      expect((await as(ADMIN_AUTH, 'select * from session_messages')).length).toBe(1)
      await q(`select set_admin_permissions($1, $2, array['view_sessions'])`, [superId, adminId])
      expect((await as(ADMIN_AUTH, 'select * from session_messages')).length).toBe(0)
      expect((await as(ADMIN_AUTH, 'select * from usage_sessions')).length).toBe(1)
      expect((await as(SUPER_AUTH, 'select * from session_messages')).length).toBe(1)
    })

    it('shows nothing to signed-in users without an admin profile or to revoked admins', async () => {
      await newCandidate()
      expect((await as('00000000-0000-0000-0000-00000000ffff', 'select * from profiles')).length).toBe(0)
      await q(`update profiles set status = 'revoked' where id = $1`, [adminId])
      expect((await as(ADMIN_AUTH, 'select * from profiles')).length).toBe(0)
    })

    it('blocks direct writes and server-only functions', async () => {
      await db.query('savepoint w')
      await db.query('set local role authenticated')
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [SUPER_AUTH])
      await expect(db.query(`update balances set minutes = 9999`)).rejects.toThrow(/permission denied/)
      await db.query('rollback to savepoint w')
      await db.query('savepoint w2')
      await db.query('set local role authenticated')
      await expect(db.query(`select get_provider_key('anthropic')`)).rejects.toThrow(/permission denied/)
      await db.query('rollback to savepoint w2')
      await newCandidate()
      expect((await as(SUPER_AUTH, 'select * from access_codes')).length).toBe(0)
      expect((await as(SUPER_AUTH, 'select * from device_sessions')).length).toBe(0)
    })
  })

  describe('transcripts need sessions', () => {
    it('drops Read transcripts when See sessions is missing, and checks both', async () => {
      await q(`select set_admin_permissions($1, $2, array['view_transcripts'])`, [superId, adminId])
      expect((await one<{ p: string[] }>(`select permissions as p from profiles where id = $1`, [adminId])).p).toEqual([])
      await q(`update profiles set permissions = array['view_transcripts'] where id = $1`, [adminId]) // e.g. set before this rule
      expect((await one<{ ok: boolean }>(`select _has_perm($1, 'view_transcripts') as ok`, [adminId])).ok).toBe(false)
      await q(`select set_admin_permissions($1, $2, array['view_sessions', 'view_transcripts'])`, [superId, adminId])
      expect((await one<{ ok: boolean }>(`select _has_perm($1, 'view_transcripts') as ok`, [adminId])).ok).toBe(true)
    })
  })

  describe('cross-device sync', () => {
    const put = async (user: string, records: unknown[]): Promise<number> =>
      (await one<{ n: number }>(`select sync_put($1, $2::jsonb) as n`, [user, JSON.stringify(records)])).n
    const rows = (user: string) =>
      q<{ kind: string; id: string; data: { v?: number } | null; deleted: boolean; has_file: boolean; rev: string }>(
        `select kind, id, data, deleted, has_file, rev from candidate_records where user_id = $1 order by rev`,
        [user]
      )

    it('stores records and keeps the newest copy', async () => {
      const c = await newCandidate()
      expect(await put(c, [{ kind: 'session', id: 's1', updatedAt: 100, data: { v: 1 } }])).toBe(1)
      expect(await put(c, [{ kind: 'session', id: 's1', updatedAt: 50, data: { v: 0 } }])).toBe(0) // older: ignored
      expect(await put(c, [{ kind: 'session', id: 's1', updatedAt: 200, data: { v: 2 } }])).toBe(1)
      const r = await rows(c)
      expect(r).toHaveLength(1)
      expect(r[0]!.data).toEqual({ v: 2 })
    })

    it('gives every write a new rev, so devices can pull changes since a point', async () => {
      const c = await newCandidate()
      await put(c, [{ kind: 'doc', id: 'd1', updatedAt: 1, data: { v: 1 } }, { kind: 'mock', id: 'm1', updatedAt: 1, data: { v: 1 } }])
      const [a, b] = await rows(c)
      expect(Number(b!.rev)).toBeGreaterThan(Number(a!.rev))
      await put(c, [{ kind: 'doc', id: 'd1', updatedAt: 2, data: { v: 2 } }])
      const after = await q(`select id from candidate_records where user_id = $1 and rev > $2`, [c, b!.rev])
      expect(after.map((x) => x.id)).toEqual(['d1'])
    })

    it('keeps deletions as tombstones and clears the PDF flag', async () => {
      const c = await newCandidate()
      await put(c, [{ kind: 'doc', id: 'd1', updatedAt: 1, data: { name: 'cv.pdf' } }])
      expect((await one<{ ok: boolean }>(`select sync_mark_file($1, 'd1') as ok`, [c])).ok).toBe(true)
      await put(c, [{ kind: 'doc', id: 'd1', updatedAt: 2, data: { name: 'renamed.pdf' } }])
      expect((await rows(c))[0]!.has_file).toBe(true) // a rename keeps the PDF
      await put(c, [{ kind: 'doc', id: 'd1', updatedAt: 3, deleted: true }])
      const [r] = await rows(c)
      expect(r!.deleted).toBe(true)
      expect(r!.data).toBeNull()
      expect(r!.has_file).toBe(false)
    })

    it('keeps candidates apart and refuses admins', async () => {
      const a = await newCandidate()
      const b = await newCandidate()
      await put(a, [{ kind: 'session', id: 'same', updatedAt: 1, data: { v: 1 } }])
      await put(b, [{ kind: 'session', id: 'same', updatedAt: 1, data: { v: 9 } }])
      expect((await rows(a))[0]!.data).toEqual({ v: 1 })
      await fails(`select sync_put($1, '[]'::jsonb)`, [adminId], 'not_allowed')
      // Signed-in admins (and anyone else outside the API) cannot read or call any of it.
      await db.query('savepoint s')
      await db.query('set local role authenticated')
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [SUPER_AUTH])
      await expect(db.query(`select * from candidate_records`)).rejects.toThrow(/permission denied/)
      await db.query('rollback to savepoint s')
      await db.query('savepoint s2')
      await db.query('set local role authenticated')
      await expect(db.query(`select sync_put($1, '[]'::jsonb)`, [a])).rejects.toThrow(/permission denied/)
      await db.query('rollback to savepoint s2')
    })
  })
})
