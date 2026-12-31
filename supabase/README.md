# CardKhata backend (v2)

Supabase project for CardKhata v2. The Supabase CLI expects this folder at the repo root.

```
supabase/
  migrations/   Postgres tables + row-level security, one numbered SQL file per change
  functions/    Edge functions: statement parser, reconciliation, email reminders
```

Not set up yet:

- `config.toml` is created by `supabase init`. The Supabase CLI isn't installed on this Mac yet.
- No tables or functions exist yet. They wait for PLAN-v2.md.

Rules carried over from v1:

- Money is integer paisa (`bigint`), never `numeric`/`float` for amounts.
- Only the last 4 digits of a card are ever stored.
- Every table holding user data gets row-level security in the same migration that creates it.
- No keys or service-role secrets in the repo. Use `supabase secrets` and a gitignored `.env`.
