# Notes for Claude

- Next.js **16**: the middleware file is `src/proxy.ts`; `params`/`searchParams`/`cookies()` are async. Read `node_modules/next/dist/docs/` before using unfamiliar APIs.
- All writes go through SQL functions in `supabase/migrations` (service role only). Pages read with the user client so RLS applies. Don't add direct table writes from the app.
- Hours are integer minutes everywhere; convert only for display (`src/lib/format.ts`).
- Never log or return provider keys, access codes, refresh tokens, transcripts or prompts.
- Desktop API contract lives in `docs/API.md`; keep it in sync with `src/app/api/v1`.
- Checks before finishing: `npm run typecheck`, `npm test`, and `npm run test:db` when SQL changes (needs `TEST_DATABASE_URL`).
