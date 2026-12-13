-- Permanently deletes a candidate and everything that belongs to them. Super admins only.
--
-- Removed by the cascades on public.profiles: access codes, device sessions, hours balance,
-- hours ledger, sessions and their transcripts/answers, and synced records (sessions,
-- resumes, mock interviews). The resume PDFs in Storage are removed by the server before
-- this runs, so a failure there leaves the candidate in place and the delete can be retried.
--
-- The audit entry is kept, but only the candidate's id is recorded: not their name or email.

create or replace function public.delete_candidate(p_actor uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_actor(p_actor, true);
  perform public._require_candidate(p_user);
  perform public._end_running(p_user, 'admin');
  perform public._audit(p_actor, 'candidate.delete', null, jsonb_build_object('candidate_id', p_user));
  delete from public.profiles where id = p_user and role = 'candidate';
end $$;

revoke all on function public.delete_candidate(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_candidate(uuid, uuid) to service_role;
