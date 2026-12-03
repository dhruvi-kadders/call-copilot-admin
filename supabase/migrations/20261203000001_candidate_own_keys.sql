-- Per-candidate switch: may this candidate see and edit the API keys section
-- in the desktop app? Off by default (the organisation's keys are used).

alter table public.profiles add column allow_own_keys boolean not null default false;

create or replace function public.set_allow_own_keys(p_actor uuid, p_user uuid, p_allow boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_actor(p_actor);
  perform public._require_candidate(p_user);
  update public.profiles set allow_own_keys = p_allow where id = p_user;
  perform public._audit(p_actor, case when p_allow then 'candidate.own_keys_on' else 'candidate.own_keys_off' end, p_user, '{}'::jsonb);
end $$;

revoke all on function public.set_allow_own_keys(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_allow_own_keys(uuid, uuid, boolean) to service_role;

-- New column goes at the end so the existing view can be replaced in place.
create or replace view public.candidate_overview with (security_invoker = true) as
select p.id, p.email, p.full_name, p.status, p.device_id, p.created_at, p.last_active_at, p.created_by,
       coalesce(b.minutes, 0) as minutes_left,
       coalesce(u.used, 0)::int as minutes_used,
       coalesce(u.live, false) as is_live,
       p.allow_own_keys
from public.profiles p
left join public.balances b on b.user_id = p.id
left join lateral (
  select sum(minutes_charged) as used, bool_or(status = 'running') as live
  from public.usage_sessions s where s.user_id = p.id
) u on true
where p.role = 'candidate';
