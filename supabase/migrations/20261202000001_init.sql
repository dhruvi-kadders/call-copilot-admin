-- Call Copilot admin backend: schema, RLS and server-side functions.
--
-- Conventions
--   * Hours are stored as integer MINUTES everywhere (1 credit = 60 minutes).
--   * Admin browsers read through RLS (role checked by is_admin()/is_super_admin()).
--   * Every write goes through a SECURITY DEFINER function that only the
--     service_role (the Next.js server) may execute. The server checks who is
--     calling and passes the acting admin's profile id as p_actor.
--   * Provider API keys live in Supabase Vault; only last4 is stored in tables.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- types
create type public.app_role       as enum ('super_admin', 'admin', 'candidate');
create type public.profile_status as enum ('invited', 'active', 'revoked');
create type public.usage_kind     as enum ('live', 'mock');
create type public.usage_status   as enum ('running', 'ended');
create type public.ledger_kind    as enum ('grant', 'usage', 'refund', 'correction');
create type public.message_type   as enum ('transcript', 'answer');
create type public.provider_name  as enum ('anthropic', 'deepgram');

-- ---------------------------------------------------------------- tables
create table public.profiles (
  id           uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique,                 -- set for admins (Supabase Auth); null for candidates
  email        text not null,
  full_name    text not null,
  role         public.app_role not null,
  status       public.profile_status not null default 'invited',
  device_id    text,                        -- candidates: the one computer they are bound to
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  last_active_at timestamptz,
  constraint profiles_email_lower check (email = lower(email)),
  constraint profiles_name_len check (char_length(full_name) between 1 and 120)
);
create unique index profiles_email_role_uniq on public.profiles (email, (role = 'candidate'));
create index profiles_role_idx on public.profiles (role);

create table public.access_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  code_hash  text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index access_codes_user_idx on public.access_codes (user_id);

create table public.device_sessions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles(id) on delete cascade,
  device_id          text not null,
  refresh_token_hash text not null unique,
  created_at         timestamptz not null default now(),
  last_seen_at       timestamptz not null default now(),
  revoked_at         timestamptz
);
create index device_sessions_user_idx on public.device_sessions (user_id);

create table public.balances (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  minutes    integer not null default 0 check (minutes >= 0),
  updated_at timestamptz not null default now()
);

create table public.credit_ledger (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles(id) on delete cascade,
  delta_minutes    integer not null,
  kind             public.ledger_kind not null,
  usage_session_id uuid,
  actor_id         uuid references public.profiles(id),
  note             text,
  created_at       timestamptz not null default now()
);
create index credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);

create table public.usage_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles(id) on delete cascade,
  kind              public.usage_kind not null,
  title             text not null default '',
  status            public.usage_status not null default 'running',
  started_at        timestamptz not null default now(),
  last_heartbeat_at timestamptz not null default now(),
  last_charge_at    timestamptz not null default now(),
  ended_at          timestamptz,
  ended_by          text,                    -- 'user' | 'credits' | 'timeout' | 'admin'
  minutes_charged   integer not null default 0,
  device_id         text,
  answer_count      integer not null default 0,
  mock_score        integer,
  mock_report       jsonb
);
create index usage_sessions_user_idx on public.usage_sessions (user_id, started_at desc);
create unique index usage_sessions_one_running on public.usage_sessions (user_id) where status = 'running';

alter table public.credit_ledger
  add constraint credit_ledger_usage_fk foreign key (usage_session_id) references public.usage_sessions(id) on delete set null;

create table public.session_messages (
  id               bigint generated always as identity primary key,
  usage_session_id uuid not null references public.usage_sessions(id) on delete cascade,
  seq              integer not null,
  type             public.message_type not null,
  speaker          text,                     -- 'them' | 'you' for transcript lines
  question         text,                     -- for answers
  text             text not null,
  at               timestamptz not null,
  unique (usage_session_id, seq)
);

create table public.provider_keys (
  provider        public.provider_name primary key,
  vault_secret_id uuid not null,
  last4           text not null,
  status          text not null default 'ok' check (status in ('ok', 'failing')),
  last_checked_at timestamptz,
  last_error      text,
  updated_by      uuid references public.profiles(id),
  updated_at      timestamptz not null default now()
);

create table public.app_settings (
  id                        integer primary key default 1 check (id = 1),
  answer_model              text not null default 'claude-sonnet-4-5',
  fast_model                text not null default 'claude-haiku-4-5',
  stt_model                 text not null default 'nova-3',
  default_voice             text not null default 'aura-2-thalia-en',
  transcript_retention_days integer not null default 90 check (transcript_retention_days between 7 and 3650),
  min_start_minutes         integer not null default 6 check (min_start_minutes between 1 and 60),
  updated_by                uuid references public.profiles(id),
  updated_at                timestamptz not null default now()
);
insert into public.app_settings (id) values (1);

create table public.audit_log (
  id             bigint generated always as identity primary key,
  actor_id       uuid references public.profiles(id),
  action         text not null,
  target_user_id uuid references public.profiles(id) on delete set null,
  details        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------- role helpers (RLS)
create or replace function public.current_profile_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles
  where auth_user_id = auth.uid() and status = 'active' and role in ('admin', 'super_admin')
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_profile_role() in ('admin', 'super_admin'), false)
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_profile_role() = 'super_admin', false)
$$;

-- ---------------------------------------------------------------- RLS
alter table public.profiles         enable row level security;
alter table public.access_codes     enable row level security;
alter table public.device_sessions  enable row level security;
alter table public.balances         enable row level security;
alter table public.credit_ledger    enable row level security;
alter table public.usage_sessions   enable row level security;
alter table public.session_messages enable row level security;
alter table public.provider_keys    enable row level security;
alter table public.app_settings     enable row level security;
alter table public.audit_log        enable row level security;

-- Admins read everything about candidates and the admin list. No direct writes.
create policy profiles_admin_read  on public.profiles         for select to authenticated using (public.is_admin());
create policy balances_admin_read  on public.balances         for select to authenticated using (public.is_admin());
create policy ledger_admin_read    on public.credit_ledger    for select to authenticated using (public.is_admin());
create policy usage_admin_read     on public.usage_sessions   for select to authenticated using (public.is_admin());
create policy messages_admin_read  on public.session_messages for select to authenticated using (public.is_admin());
create policy devices_admin_read   on public.device_sessions  for select to authenticated using (public.is_admin());
-- Super admins only.
create policy keys_super_read      on public.provider_keys    for select to authenticated using (public.is_super_admin());
create policy settings_super_read  on public.app_settings     for select to authenticated using (public.is_super_admin());
create policy audit_super_read     on public.audit_log        for select to authenticated using (public.is_super_admin());
-- access_codes: no policies -> nobody but the server can read (only hashes are stored anyway).

revoke all on all tables in schema public from anon;
revoke insert, update, delete on all tables in schema public from authenticated;
grant select on all tables in schema public to authenticated;

-- ---------------------------------------------------------------- internal helpers
create or replace function public._audit(p_actor uuid, p_action text, p_target uuid, p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_id, action, target_user_id, details) values (p_actor, p_action, p_target, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function public._require_actor(p_actor uuid, p_super boolean default false)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare a public.profiles;
begin
  select * into a from public.profiles where id = p_actor;
  if a.id is null or a.status <> 'active' or a.role not in ('admin', 'super_admin') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_super and a.role <> 'super_admin' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return a;
end $$;

create or replace function public._require_candidate(p_user uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare c public.profiles;
begin
  select * into c from public.profiles where id = p_user and role = 'candidate';
  if c.id is null then raise exception 'candidate_not_found' using errcode = 'P0002'; end if;
  return c;
end $$;

-- ---------------------------------------------------------------- admin: candidates & hours
create or replace function public.create_candidate(
  p_actor uuid, p_full_name text, p_email text, p_minutes integer, p_code_hash text, p_code_expires timestamptz
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_actor(p_actor);
  if p_minutes < 0 or p_minutes > 600000 then raise exception 'invalid_minutes' using errcode = '22023'; end if;
  if exists (select 1 from public.profiles where email = lower(trim(p_email)) and role = 'candidate') then
    raise exception 'email_taken' using errcode = '23505';
  end if;
  insert into public.profiles (email, full_name, role, status, created_by)
    values (lower(trim(p_email)), trim(p_full_name), 'candidate', 'invited', p_actor)
    returning id into v_id;
  insert into public.balances (user_id, minutes) values (v_id, p_minutes);
  if p_minutes > 0 then
    insert into public.credit_ledger (user_id, delta_minutes, kind, actor_id, note) values (v_id, p_minutes, 'grant', p_actor, 'Initial hours');
  end if;
  insert into public.access_codes (user_id, code_hash, expires_at, created_by) values (v_id, p_code_hash, p_code_expires, p_actor);
  perform public._audit(p_actor, 'candidate.create', v_id, jsonb_build_object('minutes', p_minutes));
  return v_id;
end $$;

create or replace function public.adjust_minutes(p_actor uuid, p_user uuid, p_delta integer, p_note text)
returns integer language plpgsql security definer set search_path = public as $$
declare v_bal integer;
begin
  perform public._require_actor(p_actor);
  perform public._require_candidate(p_user);
  if p_delta = 0 or abs(p_delta) > 600000 then raise exception 'invalid_minutes' using errcode = '22023'; end if;
  select minutes into v_bal from public.balances where user_id = p_user for update;
  if v_bal + p_delta < 0 then raise exception 'insufficient_minutes' using errcode = '22023'; end if;
  update public.balances set minutes = minutes + p_delta, updated_at = now() where user_id = p_user returning minutes into v_bal;
  insert into public.credit_ledger (user_id, delta_minutes, kind, actor_id, note)
    values (p_user, p_delta, (case when p_delta > 0 then 'grant' else 'correction' end)::public.ledger_kind, p_actor, nullif(trim(coalesce(p_note, '')), ''));
  perform public._audit(p_actor, case when p_delta > 0 then 'hours.add' else 'hours.remove' end, p_user, jsonb_build_object('minutes', p_delta));
  return v_bal;
end $$;

-- New code: old unused codes are revoked, device binding and sign-ins are cleared,
-- and a revoked candidate becomes 'invited' again.
create or replace function public.regenerate_code(p_actor uuid, p_user uuid, p_code_hash text, p_code_expires timestamptz)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_actor(p_actor);
  perform public._require_candidate(p_user);
  update public.access_codes set revoked_at = now() where user_id = p_user and used_at is null and revoked_at is null;
  update public.device_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  update public.profiles set device_id = null, status = 'invited' where id = p_user;
  insert into public.access_codes (user_id, code_hash, expires_at, created_by) values (p_user, p_code_hash, p_code_expires, p_actor);
  perform public._audit(p_actor, 'candidate.regenerate_code', p_user, '{}'::jsonb);
end $$;

create or replace function public.reset_device(p_actor uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_actor(p_actor);
  perform public._require_candidate(p_user);
  update public.device_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  update public.profiles set device_id = null where id = p_user;
  perform public._audit(p_actor, 'candidate.reset_device', p_user, '{}'::jsonb);
end $$;

create or replace function public.revoke_candidate(p_actor uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_actor(p_actor);
  perform public._require_candidate(p_user);
  update public.profiles set status = 'revoked' where id = p_user;
  update public.access_codes set revoked_at = now() where user_id = p_user and used_at is null and revoked_at is null;
  update public.device_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  perform public._end_running(p_user, 'admin');
  perform public._audit(p_actor, 'candidate.revoke', p_user, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------- admin: team
-- Called after the server has created/invited the Supabase Auth user.
create or replace function public.upsert_admin(p_actor uuid, p_auth_user uuid, p_email text, p_full_name text, p_role public.app_role)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_actor(p_actor, true);
  if p_role not in ('admin', 'super_admin') then raise exception 'invalid_role' using errcode = '22023'; end if;
  insert into public.profiles (auth_user_id, email, full_name, role, status, created_by)
    values (p_auth_user, lower(trim(p_email)), trim(p_full_name), p_role, 'invited', p_actor)
  on conflict (auth_user_id) do update set role = excluded.role, full_name = excluded.full_name,
    status = case when public.profiles.status = 'revoked' then 'invited' else public.profiles.status end
  returning id into v_id;
  perform public._audit(p_actor, 'admin.invite', v_id, jsonb_build_object('role', p_role));
  return v_id;
end $$;

create or replace function public._super_admin_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.profiles where role = 'super_admin' and status <> 'revoked'
$$;

create or replace function public.set_admin_role(p_actor uuid, p_target uuid, p_role public.app_role)
returns void language plpgsql security definer set search_path = public as $$
declare t public.profiles;
begin
  perform public._require_actor(p_actor, true);
  if p_actor = p_target then raise exception 'cannot_change_self' using errcode = '42501'; end if;
  if p_role not in ('admin', 'super_admin') then raise exception 'invalid_role' using errcode = '22023'; end if;
  select * into t from public.profiles where id = p_target and role in ('admin', 'super_admin') for update;
  if t.id is null then raise exception 'admin_not_found' using errcode = 'P0002'; end if;
  if t.role = 'super_admin' and p_role = 'admin' and public._super_admin_count() <= 1 then
    raise exception 'last_super_admin' using errcode = '42501';
  end if;
  update public.profiles set role = p_role where id = p_target;
  perform public._audit(p_actor, 'admin.set_role', p_target, jsonb_build_object('role', p_role));
end $$;

create or replace function public.remove_admin(p_actor uuid, p_target uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare t public.profiles;
begin
  perform public._require_actor(p_actor, true);
  if p_actor = p_target then raise exception 'cannot_change_self' using errcode = '42501'; end if;
  select * into t from public.profiles where id = p_target and role in ('admin', 'super_admin') for update;
  if t.id is null then raise exception 'admin_not_found' using errcode = 'P0002'; end if;
  if t.role = 'super_admin' and public._super_admin_count() <= 1 then
    raise exception 'last_super_admin' using errcode = '42501';
  end if;
  update public.profiles set status = 'revoked' where id = p_target;
  perform public._audit(p_actor, 'admin.remove', p_target, '{}'::jsonb);
  return t.auth_user_id;
end $$;

-- Marks an invited admin active the first time they sign in.
create or replace function public.activate_admin(p_auth_user uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  update public.profiles set status = 'active', last_active_at = now()
    where auth_user_id = p_auth_user and status in ('invited', 'active')
    returning * into p;
  return p;
end $$;

-- ---------------------------------------------------------------- desktop: sign in once
create or replace function public.redeem_code(p_code_hash text, p_device_id text, p_refresh_hash text)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.access_codes; u public.profiles;
begin
  select * into c from public.access_codes where code_hash = p_code_hash for update;
  if c.id is null or c.revoked_at is not null or c.used_at is not null or c.expires_at < now() then
    raise exception 'invalid_code' using errcode = '28000';
  end if;
  select * into u from public.profiles where id = c.user_id for update;
  if u.status = 'revoked' then raise exception 'invalid_code' using errcode = '28000'; end if;
  if u.device_id is not null and u.device_id <> p_device_id then
    raise exception 'device_mismatch' using errcode = '28000';
  end if;
  update public.access_codes set used_at = now() where id = c.id;
  update public.profiles set device_id = p_device_id, status = 'active', last_active_at = now() where id = u.id;
  update public.device_sessions set revoked_at = now() where user_id = u.id and revoked_at is null;
  insert into public.device_sessions (user_id, device_id, refresh_token_hash) values (u.id, p_device_id, p_refresh_hash);
  perform public._audit(null, 'candidate.sign_in', u.id, jsonb_build_object('device', left(p_device_id, 12)));
  return u.id;
end $$;

-- Refresh tokens rotate on every use. Reusing an old one revokes the device session.
create or replace function public.rotate_refresh(p_old_hash text, p_new_hash text, p_device_id text)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.device_sessions; u public.profiles;
begin
  select * into d from public.device_sessions where refresh_token_hash = p_old_hash for update;
  if d.id is null then raise exception 'invalid_refresh' using errcode = '28000'; end if;
  if d.revoked_at is not null or d.device_id <> p_device_id then
    raise exception 'invalid_refresh' using errcode = '28000';
  end if;
  select * into u from public.profiles where id = d.user_id;
  if u.status <> 'active' or u.device_id is distinct from p_device_id then
    update public.device_sessions set revoked_at = now() where id = d.id;
    raise exception 'invalid_refresh' using errcode = '28000';
  end if;
  update public.device_sessions set refresh_token_hash = p_new_hash, last_seen_at = now() where id = d.id;
  update public.profiles set last_active_at = now() where id = u.id;
  return u.id;
end $$;

-- Cheap check used on every desktop request (access tokens are short-lived JWTs).
create or replace function public.candidate_is_active(p_user uuid, p_device_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_user and role = 'candidate' and status = 'active' and device_id = p_device_id)
$$;

-- ---------------------------------------------------------------- desktop: metering
create or replace function public._end_running(p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.usage_sessions;
begin
  for s in select * from public.usage_sessions where user_id = p_user and status = 'running' for update loop
    update public.usage_sessions set status = 'ended', ended_at = now(), ended_by = p_reason where id = s.id;
    if s.minutes_charged > 0 then
      insert into public.credit_ledger (user_id, delta_minutes, kind, usage_session_id, note)
        values (p_user, -s.minutes_charged, 'usage', s.id, s.kind::text || ' session');
    end if;
  end loop;
end $$;

-- Starts a session and charges its first minute.
create or replace function public.start_usage(p_user uuid, p_kind public.usage_kind, p_title text, p_device_id text)
returns table (usage_id uuid, minutes_left integer) language plpgsql security definer set search_path = public as $$
declare v_bal integer; v_min integer; v_id uuid;
begin
  if not public.candidate_is_active(p_user, p_device_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select min_start_minutes into v_min from public.app_settings where id = 1;
  select minutes into v_bal from public.balances where user_id = p_user for update;
  if coalesce(v_bal, 0) < v_min then raise exception 'insufficient_minutes' using errcode = '22023'; end if;
  if exists (select 1 from public.usage_sessions where user_id = p_user and status = 'running') then
    -- A crashed app may leave a session open; close it if it stopped heartbeating.
    if exists (select 1 from public.usage_sessions where user_id = p_user and status = 'running' and last_heartbeat_at > now() - interval '3 minutes') then
      raise exception 'session_running' using errcode = '55P03';
    end if;
    perform public._end_running(p_user, 'timeout');
  end if;
  insert into public.usage_sessions (user_id, kind, title, device_id, minutes_charged)
    values (p_user, p_kind, left(coalesce(p_title, ''), 200), p_device_id, 1) returning id into v_id;
  update public.balances set minutes = minutes - 1, updated_at = now() where user_id = p_user returning minutes into v_bal;
  update public.profiles set last_active_at = now() where id = p_user;
  return query select v_id, v_bal;
end $$;

-- Called every ~60 s. Charges one minute per elapsed minute (never more than
-- once per 55 s, so retries don't double-charge). Ends the session at zero.
create or replace function public.heartbeat_usage(p_user uuid, p_usage uuid)
returns table (status public.usage_status, minutes_left integer, ended_by text)
language plpgsql security definer set search_path = public as $$
declare s public.usage_sessions; v_bal integer; v_due integer;
begin
  select * into s from public.usage_sessions where id = p_usage and user_id = p_user for update;
  if s.id is null then raise exception 'usage_not_found' using errcode = 'P0002'; end if;
  select minutes into v_bal from public.balances where user_id = p_user for update;
  if s.status = 'ended' then return query select s.status, v_bal, s.ended_by; return; end if;
  v_due := floor(extract(epoch from (now() - s.last_charge_at)) / 55)::int;
  v_due := least(v_due, 3);                 -- at most 3 minutes per heartbeat (gaps longer than that time out)
  v_due := least(v_due, v_bal);
  if v_due > 0 then
    update public.balances set minutes = minutes - v_due, updated_at = now() where user_id = p_user returning minutes into v_bal;
    update public.usage_sessions set minutes_charged = minutes_charged + v_due, last_charge_at = now(), last_heartbeat_at = now() where id = s.id;
  else
    update public.usage_sessions set last_heartbeat_at = now() where id = s.id;
  end if;
  if v_bal <= 0 then
    perform public._end_running(p_user, 'credits');
    return query select 'ended'::public.usage_status, 0, 'credits'::text;
    return;
  end if;
  return query select 'running'::public.usage_status, v_bal, null::text;
end $$;

create or replace function public.end_usage(p_user uuid, p_usage uuid, p_answer_count integer default null, p_mock_score integer default null, p_mock_report jsonb default null)
returns integer language plpgsql security definer set search_path = public as $$
declare s public.usage_sessions; v_bal integer;
begin
  select * into s from public.usage_sessions where id = p_usage and user_id = p_user for update;
  if s.id is null then raise exception 'usage_not_found' using errcode = 'P0002'; end if;
  update public.usage_sessions set
    answer_count = coalesce(p_answer_count, answer_count),
    mock_score   = coalesce(p_mock_score, mock_score),
    mock_report  = coalesce(p_mock_report, mock_report)
  where id = s.id;
  if s.status = 'running' then
    update public.usage_sessions set status = 'ended', ended_at = now(), ended_by = 'user' where id = s.id;
    if s.minutes_charged > 0 then
      insert into public.credit_ledger (user_id, delta_minutes, kind, usage_session_id, note)
        values (p_user, -s.minutes_charged, 'usage', s.id, s.kind::text || ' session');
    end if;
  end if;
  select minutes into v_bal from public.balances where user_id = p_user;
  return v_bal;
end $$;

-- Idempotent: retried batches are ignored by (usage_session_id, seq).
create or replace function public.append_messages(p_user uuid, p_usage uuid, p_messages jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  if not exists (select 1 from public.usage_sessions where id = p_usage and user_id = p_user) then
    raise exception 'usage_not_found' using errcode = 'P0002';
  end if;
  with rows as (
    insert into public.session_messages (usage_session_id, seq, type, speaker, question, text, at)
    select p_usage, (m->>'seq')::int, (m->>'type')::public.message_type, nullif(m->>'speaker', ''),
           nullif(m->>'question', ''), left(m->>'text', 20000), coalesce((m->>'at')::timestamptz, now())
    from jsonb_array_elements(p_messages) m
    on conflict (usage_session_id, seq) do nothing
    returning type
  )
  select count(*) into v_count from rows;
  update public.usage_sessions set answer_count = (select count(*) from public.session_messages where usage_session_id = p_usage and type = 'answer')
    where id = p_usage;
  return v_count;
end $$;

-- Run every minute by pg_cron: sessions with no heartbeat for 3 minutes end.
create or replace function public.close_stale_sessions()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select distinct user_id from public.usage_sessions where status = 'running' and last_heartbeat_at < now() - interval '3 minutes' loop
    perform public._end_running(r.user_id, 'timeout');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.purge_old_transcripts()
returns integer language plpgsql security definer set search_path = public as $$
declare v_days integer; n integer;
begin
  select transcript_retention_days into v_days from public.app_settings where id = 1;
  delete from public.session_messages m using public.usage_sessions s
    where m.usage_session_id = s.id and s.status = 'ended' and s.ended_at < now() - make_interval(days => v_days);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- settings & API keys (Vault)
create or replace function public.set_provider_key(p_actor uuid, p_provider public.provider_name, p_secret text)
returns void language plpgsql security definer set search_path = public, vault as $$
declare k public.provider_keys; v_id uuid;
begin
  perform public._require_actor(p_actor, true);
  if char_length(p_secret) < 16 then raise exception 'invalid_key' using errcode = '22023'; end if;
  select * into k from public.provider_keys where provider = p_provider for update;
  if k.provider is null then
    v_id := vault.create_secret(p_secret, 'provider_key_' || p_provider::text, 'Call Copilot ' || p_provider::text || ' API key');
    insert into public.provider_keys (provider, vault_secret_id, last4, status, last_checked_at, updated_by)
      values (p_provider, v_id, right(p_secret, 4), 'ok', now(), p_actor);
  else
    perform vault.update_secret(k.vault_secret_id, p_secret);
    update public.provider_keys set last4 = right(p_secret, 4), status = 'ok', last_error = null,
      last_checked_at = now(), updated_by = p_actor, updated_at = now() where provider = p_provider;
  end if;
  perform public._audit(p_actor, 'settings.key_replace', null, jsonb_build_object('provider', p_provider, 'last4', right(p_secret, 4)));
end $$;

create or replace function public.get_provider_key(p_provider public.provider_name)
returns text language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret from public.provider_keys k join vault.decrypted_secrets s on s.id = k.vault_secret_id
  where k.provider = p_provider
$$;

create or replace function public.record_key_check(p_provider public.provider_name, p_ok boolean, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.provider_keys set status = case when p_ok then 'ok' else 'failing' end,
    last_error = case when p_ok then null else left(p_error, 300) end, last_checked_at = now()
  where provider = p_provider;
$$;

create or replace function public.update_settings(p_actor uuid, p_settings jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_actor(p_actor, true);
  update public.app_settings set
    answer_model              = coalesce(p_settings->>'answer_model', answer_model),
    fast_model                = coalesce(p_settings->>'fast_model', fast_model),
    stt_model                 = coalesce(p_settings->>'stt_model', stt_model),
    default_voice             = coalesce(p_settings->>'default_voice', default_voice),
    transcript_retention_days = coalesce((p_settings->>'transcript_retention_days')::int, transcript_retention_days),
    min_start_minutes         = coalesce((p_settings->>'min_start_minutes')::int, min_start_minutes),
    updated_by = p_actor, updated_at = now()
  where id = 1;
  perform public._audit(p_actor, 'settings.update', null, p_settings);
end $$;

-- Records that an admin opened a transcript.
create or replace function public.log_transcript_view(p_actor uuid, p_usage uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  perform public._require_actor(p_actor);
  select user_id into v_user from public.usage_sessions where id = p_usage;
  perform public._audit(p_actor, 'session.view', v_user, jsonb_build_object('usage_id', p_usage));
end $$;

-- ---------------------------------------------------------------- function privileges
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname not in ('is_admin', 'is_super_admin', 'current_profile_role')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant execute on function public.is_admin(), public.is_super_admin(), public.current_profile_role() to authenticated;

-- ---------------------------------------------------------------- realtime + schedules
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.session_messages, public.usage_sessions;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('close-stale-sessions', '* * * * *', 'select public.close_stale_sessions()');
    perform cron.schedule('purge-old-transcripts', '17 3 * * *', 'select public.purge_old_transcripts()');
  end if;
end $$;

-- ---------------------------------------------------------------- read model for the Candidates page
create view public.candidate_overview with (security_invoker = true) as
select p.id, p.email, p.full_name, p.status, p.device_id, p.created_at, p.last_active_at, p.created_by,
       coalesce(b.minutes, 0) as minutes_left,
       coalesce(u.used, 0)::int as minutes_used,
       coalesce(u.live, false) as is_live
from public.profiles p
left join public.balances b on b.user_id = p.id
left join lateral (
  select sum(minutes_charged) as used, bool_or(status = 'running') as live
  from public.usage_sessions s where s.user_id = p.id
) u on true
where p.role = 'candidate';
grant select on public.candidate_overview to authenticated;
