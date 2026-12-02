# Call Copilot Admin

Admin panel and backend API for Call Copilot's credit system.

- **Admins** add candidates, give them hours (1 credit = 1 hour), share one-time access codes, and review sessions, transcripts and AI answers. A running session can be watched live.
- **Super admins** also invite and manage admins, set the organisation's Anthropic and Deepgram API keys, and choose the default models.
- **The desktop app** signs in once with an access code, then calls this API to start metered sessions, send heartbeats, upload transcripts and use Claude/Deepgram. API keys never leave the server.

Stack: Next.js 16 (App Router) on Vercel · Supabase (Postgres, Auth, Vault, Realtime, pg_cron) · TypeScript · Zod · Vitest.

## How it fits together

```
Admin's browser ──► Vercel (this app) ──► Supabase (data, admin logins, Vault keys)
Desktop app ──────► /api/v1/* ─────────► Supabase + Anthropic (proxied)
Desktop app ──────► Deepgram directly with a 30-second token from /api/v1/deepgram/token
```

- Admin pages read through Supabase row level security as the signed-in admin.
- Every write goes through a SQL function that only the server (service role) can run. The function checks the acting admin's role and writes the audit log.
- Hours are stored as integer minutes. A session charges its first minute at start, then one minute per heartbeat (about every 60 s). It ends automatically at zero, or after 3 minutes without a heartbeat (pg_cron).

## Set up (once)

### 1. Supabase

1. Create a project at supabase.com (pick a region close to your users, e.g. Mumbai `ap-south-1`).
2. **Database → Extensions:** enable `pg_cron` (Vault and pgcrypto are on by default).
3. Run the migration: either paste `supabase/migrations/20261202000001_init.sql` into the SQL editor, or with the Supabase CLI:
   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push
   ```
   If you enabled `pg_cron` after running the migration, run the two `cron.schedule(...)` lines at the end of the migration by hand.
4. **Authentication → Sign In / Providers:** keep Email enabled, turn **off** "Allow new users to sign up" (admins are invited only).
5. **Authentication → URL Configuration:** set Site URL to your admin URL (e.g. `https://admin.your-domain.com`) and add `http://localhost:3000/**` to Redirect URLs for development.
6. **Authentication → Email Templates:** change the links so they go through `/auth/confirm`:
   - Invite user: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`
   - Reset password: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/auth/set-password`
7. **Create the first super admin:** Authentication → Users → Add user (email + password, auto-confirm). Then run in the SQL editor (replace the email and name):
   ```sql
   insert into public.profiles (auth_user_id, email, full_name, role, status)
   select id, lower(email), 'Your Name', 'super_admin', 'active' from auth.users where email = 'you@your-domain.com';
   ```

### 2. Vercel

1. Push this folder to its own GitHub repo, then Vercel → **Add New → Project** → import it.
2. Use the **Pro** plan: Vercel's free Hobby plan is for non-commercial use only.
3. **Settings → Environment Variables** (Production and Preview), from `.env.example`:

   | Name | Where to find it |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same page (anon / publishable key) |
   | `SUPABASE_SERVICE_ROLE_KEY` | same page (service_role / secret key) — **server only** |
   | `APP_URL` | your admin URL, e.g. `https://admin.your-domain.com` |
   | `APP_JWT_SECRET` | random, 48+ chars (see `.env.example`) |
   | `CRON_SECRET` | random, 16+ chars |
   | `RESEND_API_KEY`, `EMAIL_FROM` | optional, to email access codes |

   Changing `APP_JWT_SECRET` later signs every candidate out and invalidates unused access codes.
4. Deploy. `vercel.json` pins the region to Mumbai (`bom1`) and schedules the key health check every 15 minutes. Change the region if your Supabase project is elsewhere.
5. **Settings → Domains:** add `admin.your-domain.com`.
6. Sign in as the super admin → **Settings** → add the Anthropic and Deepgram keys (they're tested before saving).

**Previews:** point the Preview environment variables at a separate staging Supabase project so test data never mixes with real data.

## Develop locally (Windows PowerShell)

```powershell
npm install
Copy-Item .env.example .env.local   # then fill in the values
npm run dev                          # http://localhost:3000
```

## Tests

```powershell
npm run typecheck
npm test                 # unit + route tests (database tests are skipped)
```

Database tests run the real migration on a Postgres 15+ server (Supabase-only pieces are stubbed in `tests/db/supabase-stubs.sql`). They create and drop a database called `cc_schema_test`:

```powershell
$env:TEST_DATABASE_URL = "postgres://postgres:postgres@localhost:5432/postgres"
npm run test:db
```

## Project layout

```
src/app/(admin)/       candidates, candidate detail, session view, admins, settings (+ server actions)
src/app/api/v1/        desktop API (see docs/API.md)
src/app/api/cron/      key health check (Vercel Cron)
src/app/auth/          email-link landing, set password, sign out
src/lib/               env, Supabase clients, admin auth, desktop tokens/codes, providers, helpers
src/proxy.ts           refreshes the admin session cookie (Next.js 16 "proxy", formerly middleware)
supabase/migrations/   schema, RLS, SQL functions, cron jobs
tests/                 unit, route and database tests
```

## Security notes

- The service-role key, `APP_JWT_SECRET` and provider keys are only used on the server. Provider keys live in Supabase Vault; pages only ever see the last 4 characters.
- Access codes and refresh tokens are stored as keyed hashes. Codes work once, on one computer, and expire after 7 days. Refresh tokens rotate on every use.
- AI and speech routes only work while the candidate has a running, metered session, and have per-user rate limits (best effort, per server instance).
- Admin actions, transcript views and key/model changes are written to `audit_log`.
- Candidates are told on sign-in that admins can see their sessions and transcripts. Transcripts are deleted after the retention period set in Settings (default 90 days).

## Known limitations

- No email alert yet when a key starts failing; Settings shows a red banner and the status.
- Rate limits are in memory per server instance, so they're not global.
- Admins see all candidates; per-admin visibility isn't implemented.
- The desktop app doesn't use this API yet. That's the next step: see `docs/API.md`.
