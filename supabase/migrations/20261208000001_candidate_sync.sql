-- Candidate data that follows the candidate to any computer they sign in on:
-- their sessions (with transcript and answers), resumes/documents and mock interviews.
--
-- Each row is one desktop record, stored as the desktop app's own JSON. Writes are
-- last-writer-wins on the client's updated_at, and every write takes a new `rev` from a
-- sequence so a device can pull "everything changed since rev N". Deletions are kept as
-- tombstones (deleted = true, data = null) so other devices remove their copy too.
--
-- Original resume PDFs live in the private Storage bucket `candidate-docs` at
-- <user_id>/<doc id>.pdf. Only the API (service role) touches either; candidates and
-- admins have no direct access.

create sequence if not exists public.candidate_records_rev;

create table if not exists public.candidate_records (
  user_id    uuid    not null references public.profiles(id) on delete cascade,
  kind       text    not null check (kind in ('session', 'doc', 'mock')),
  id         text    not null check (char_length(id) between 1 and 100),
  data       jsonb,
  has_file   boolean not null default false,
  deleted    boolean not null default false,
  updated_at bigint  not null,                       -- client clock, ms
  rev        bigint  not null default nextval('public.candidate_records_rev'),
  primary key (user_id, kind, id),
  check (deleted or data is not null)
);
create index if not exists candidate_records_rev_idx on public.candidate_records (user_id, rev);

alter table public.candidate_records enable row level security;
-- No policies: only the service role (desktop API routes) reads or writes these rows.
revoke all on public.candidate_records from anon, authenticated;

/**
 * Upserts a batch of records for one candidate. A record is applied only when it is at
 * least as new as what is stored (by the client's updated_at). Returns how many were applied.
 */
create or replace function public.sync_put(p_user uuid, p_records jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  applied integer := 0;
  n integer;
begin
  if not exists (select 1 from public.profiles where id = p_user and role = 'candidate') then
    raise exception 'not_allowed';
  end if;
  for r in select * from jsonb_array_elements(p_records) loop
    insert into public.candidate_records as c (user_id, kind, id, data, deleted, updated_at, rev)
    values (
      p_user,
      r->>'kind',
      r->>'id',
      case when coalesce((r->>'deleted')::boolean, false) then null else r->'data' end,
      coalesce((r->>'deleted')::boolean, false),
      (r->>'updatedAt')::bigint,
      nextval('public.candidate_records_rev')
    )
    on conflict (user_id, kind, id) do update
      set data = excluded.data,
          -- the PDF flag is set only by sync_mark_file, and cleared when the doc is deleted
          has_file = c.has_file and not excluded.deleted,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          rev = excluded.rev
      where excluded.updated_at >= c.updated_at;
    get diagnostics n = row_count;
    applied := applied + n;
  end loop;
  return applied;
end $$;

/** Marks that a doc's original PDF has been uploaded to Storage. */
create or replace function public.sync_mark_file(p_user uuid, p_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.candidate_records
     set has_file = true, rev = nextval('public.candidate_records_rev')
   where user_id = p_user and kind = 'doc' and id = p_id and not deleted;
  return found;
end $$;

revoke all on function public.sync_put(uuid, jsonb), public.sync_mark_file(uuid, text) from public, anon, authenticated;
grant execute on function public.sync_put(uuid, jsonb), public.sync_mark_file(uuid, text) to service_role;

-- Private bucket for original resume / document PDFs (25 MB each).
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('candidate-docs', 'candidate-docs', false, 26214400, array['application/pdf'])
    on conflict (id) do nothing;
  end if;
end $$;
