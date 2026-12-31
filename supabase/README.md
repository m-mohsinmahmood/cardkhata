# CardKhata backend (v2)

Supabase project for CardKhata v2. The Supabase CLI expects this folder at the repo root.

```
supabase/
  migrations/   Postgres tables + row-level security, one timestamped SQL file per change
  functions/    Edge functions: statement parser, reconciliation, email reminders (from phase 3)
  tests/        Row-level security and sync-rule tests (PGlite, no server needed)
```

## Tests

```
npm run test:db
```

This runs every migration in PGlite (real Postgres compiled to WASM) on top of `tests/supabase-stub.sql`, which stands in for the parts of Supabase the migrations use: the `anon` / `authenticated` roles, their default grants, `auth.users` and `auth.uid()`. It then acts as two users and checks:
- neither user can read, insert, update or re-parent the other's rows
- signed-out requests read nothing
- conflict rules hold: last write wins, and "paid" always wins for bills

No Docker or Supabase CLI is needed.

## Setting up the real project (one time)

1. Create a project at supabase.com. PLAN-v2.md asks for the region closest to Pakistan, which is currently Mumbai (`ap-south-1`).
2. Apply the migrations. Either:
   - paste each file in `migrations/` into the SQL editor, oldest first, or
   - with the Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`.
3. **Auth → Providers → Email:** keep it enabled.
4. **Auth → Email templates → Magic link:** include `{{ .Token }}` in the body. The app signs in with a 6-digit code typed into the app, not a link.
5. **Project settings → API:** copy the project URL and the `anon` public key into `src/assets/cloud-config.json`:
   ```json
   { "supabaseUrl": "https://<ref>.supabase.co", "supabaseAnonKey": "<anon key>" }
   ```
   That file is gitignored; see `src/assets/cloud-config.example.json`. The anon key is designed to be public (row-level security protects the data), but it stays out of git all the same. **Never** put the `service_role` key in the app or in git.

Without `cloud-config.json` the app runs exactly as before, offline only, and Settings → Account says cloud sync isn't set up.

## Rules for new migrations

- Money is integer paisa (`bigint`), never `numeric`/`float`.
- Only the last 4 digits of a card are ever stored. No CVV, expiry, bank logins or OTPs.
- Every table with user data gets in the same migration:
  - `enable row level security` and select/insert/update policies on `user_id = (select auth.uid())`
  - composite foreign keys `(parent_id, user_id)` to its parents
  - the `a_sync_guard` trigger
  - `revoke all … from anon`
- Users never hard-delete: set `deleted_at`.
- Add a case to `tests/rls.test.mjs` for each new table.
