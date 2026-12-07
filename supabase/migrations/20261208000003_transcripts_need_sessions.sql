-- "Read transcripts" only makes sense together with "See sessions".
-- 1) Checks: reading transcripts requires both permissions.
-- 2) Saving permissions drops view_transcripts when view_sessions is missing.
-- 3) Existing admins with transcripts but not sessions lose transcripts.

create or replace function public._has_perm(p_profile uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = p_profile and status = 'active'
      and (
        role = 'super_admin'
        or (role = 'admin' and p_perm = any(permissions)
            and (p_perm <> 'view_transcripts' or 'view_sessions' = any(permissions)))
      )
  )
$$;

create or replace function public.set_admin_permissions(p_actor uuid, p_target uuid, p_permissions text[])
returns void language plpgsql security definer set search_path = public as $$
declare t public.profiles; v_perms text[];
begin
  perform public._require_actor(p_actor, true);
  select array(select distinct unnest(coalesce(p_permissions, '{}'))) into v_perms;
  if not (v_perms <@ public.all_admin_permissions()) then raise exception 'invalid_permission' using errcode = '22023'; end if;
  if 'view_transcripts' = any(v_perms) and not ('view_sessions' = any(v_perms)) then
    v_perms := array_remove(v_perms, 'view_transcripts');
  end if;
  select * into t from public.profiles where id = p_target and role in ('admin', 'super_admin') for update;
  if t.id is null then raise exception 'admin_not_found' using errcode = 'P0002'; end if;
  update public.profiles set permissions = v_perms where id = p_target;
  perform public._audit(p_actor, 'admin.set_permissions', p_target, jsonb_build_object('permissions', v_perms));
end $$;

update public.profiles
   set permissions = array_remove(permissions, 'view_transcripts')
 where role = 'admin' and 'view_transcripts' = any(permissions) and not ('view_sessions' = any(permissions));

revoke all on function public._has_perm(uuid, text), public.set_admin_permissions(uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public._has_perm(uuid, text), public.set_admin_permissions(uuid, uuid, text[]) to service_role;
