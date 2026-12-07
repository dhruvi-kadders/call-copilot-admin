-- Links a metered session to the desktop record it belongs to (a live session's id or a mock
-- interview's id), so a candidate's history on a new computer doesn't show the same session twice.
alter table public.usage_sessions add column if not exists client_ref text
  check (client_ref is null or char_length(client_ref) <= 100);
-- The desktop pages through a candidate's finished sessions by end time.
create index if not exists usage_sessions_user_ended_idx on public.usage_sessions (user_id, ended_at)
  where ended_at is not null;
