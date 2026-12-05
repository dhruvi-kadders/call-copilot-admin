-- Access management: what each admin may do. Super admins can do everything;
-- for admins, each permission can be switched on or off by a super admin.
--
--   add_candidates          add new candidates (and send their first code)
--   manage_credits          add or remove hours
--   manage_access           regenerate codes, reset devices, revoke / restore access
--   view_sessions           see candidates' sessions (list, live status, scores)
--   view_transcripts        open transcripts and AI answers
--   manage_api_keys_switch  turn "Show API keys in the desktop app" on or off

create or replace function public.all_admin_permissions() returns text[]
language sql immutable as $$
  select array['add_candidates', 'manage_credits', 'manage_access', 'view_sessions', 'view_transcripts', 'manage_api_keys_switch']
$$;

alter table public.profiles
  add column permissions text[] not null default public.all_admin_permissions(),
  add constraint profiles_permissions_known check (permissions <@ public.all_admin_permissions());

create or replace function public._has_perm(p_profile uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = p_profile and status = 'active'
      and (role = 'super_admin' or (role = 'admin' and p_perm = any(permissions)))
  )
$$;

create or replace function public._require_perm(p_actor uuid, p_perm text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare a public.profiles;
begin
  a := public._require_actor(p_actor);
  if not public._has_perm(p_actor, p_perm) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return a;
end $$;

-- For RLS: may the signed-in admin do this?
create or replace function public.current_admin_can(p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public._has_perm(id, p_perm) from public.profiles
                   where auth_user_id = auth.uid() and role in ('admin', 'super_admin')), false)
$$;

-- Super admins set an admin's permissions (super admins always have all of them).
create or replace function public.set_admin_permissions(p_actor uuid, p_target uuid, p_permissions text[])
returns void language plpgsql security definer set search_path = public as $$
declare t public.profiles; v_perms text[];
begin
  perform public._require_actor(p_actor, true);
  select array(select distinct unnest(coalesce(p_permissions, '{}'))) into v_perms;
  if not (v_perms <@ public.all_admin_permissions()) then raise exception 'invalid_permission' using errcode = '22023'; end if;
  select * into t from public.profiles where id = p_target and role in ('admin', 'super_admin') for update;
  if t.id is null then raise exception 'admin_not_found' using errcode = 'P0002'; end if;
  update public.profiles set permissions = v_perms where id = p_target;
  perform public._audit(p_actor, 'admin.set_permissions', p_target, jsonb_build_object('permissions', v_perms));
end $$;

-- Transcripts and AI answers: only admins allowed to read them.
drop policy messages_admin_read on public.session_messages;
create policy messages_admin_read on public.session_messages for select to authenticated
  using (public.current_admin_can('view_transcripts'));

-- Actions now check the matching permission.
create or replace function public.create_candidate(
  p_actor uuid, p_full_name text, p_email text, p_minutes integer, p_code_hash text, p_code_expires timestamptz
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_perm(p_actor, 'add_candidates');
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
  perform public._require_perm(p_actor, 'manage_credits');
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

create or replace function public.regenerate_code(p_actor uuid, p_user uuid, p_code_hash text, p_code_expires timestamptz)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_perm(p_actor, 'manage_access');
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
  perform public._require_perm(p_actor, 'manage_access');
  perform public._require_candidate(p_user);
  update public.device_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  update public.profiles set device_id = null where id = p_user;
  perform public._audit(p_actor, 'candidate.reset_device', p_user, '{}'::jsonb);
end $$;

create or replace function public.revoke_candidate(p_actor uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_perm(p_actor, 'manage_access');
  perform public._require_candidate(p_user);
  update public.profiles set status = 'revoked' where id = p_user;
  update public.access_codes set revoked_at = now() where user_id = p_user and used_at is null and revoked_at is null;
  update public.device_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  perform public._end_running(p_user, 'admin');
  perform public._audit(p_actor, 'candidate.revoke', p_user, '{}'::jsonb);
end $$;

create or replace function public.log_transcript_view(p_actor uuid, p_usage uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  perform public._require_perm(p_actor, 'view_transcripts');
  select user_id into v_user from public.usage_sessions where id = p_usage;
  perform public._audit(p_actor, 'session.view', v_user, jsonb_build_object('usage_id', p_usage));
end $$;

create or replace function public.set_allow_own_keys(p_actor uuid, p_user uuid, p_allow boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_perm(p_actor, 'manage_api_keys_switch');
  perform public._require_candidate(p_user);
  update public.profiles set allow_own_keys = p_allow where id = p_user;
  perform public._audit(p_actor, case when p_allow then 'candidate.own_keys_on' else 'candidate.own_keys_off' end, p_user, '{}'::jsonb);
end $$;

revoke all on function public._has_perm(uuid, text), public._require_perm(uuid, text),
  public.set_admin_permissions(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public._has_perm(uuid, text), public._require_perm(uuid, text),
  public.set_admin_permissions(uuid, uuid, text[]) to service_role;
grant execute on function public.current_admin_can(text), public.all_admin_permissions() to authenticated, service_role;
