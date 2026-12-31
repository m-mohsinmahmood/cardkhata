-- CardKhata v2, phase 1: accounts, banks, card accounts and the v2 data model
-- (PLAN-v2.md "Data model changes from v1"), with row-level security on every
-- table that holds user data.
--
-- Conventions
--   * Money is integer paisa (bigint). Never numeric/float for amounts.
--   * Every user-owned row has: id uuid (client-generated), user_id, created_at,
--     updated_at, deleted_at (ms since epoch, set by the client) and synced_at
--     (server clock, set by trigger; the pull cursor).
--   * Rows are never hard-deleted by users: a delete is an update that sets
--     deleted_at, so other devices learn about it.
--   * Parent/child references include user_id (composite foreign keys), so a
--     user can never attach a row to someone else's parent row.
--   * Conflicts: last write wins by updated_at, enforced here, not in the app.
--     Bills: "paid" always wins (PLAN-v2.md "Sync rules").

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.now_ms() returns bigint
  language sql volatile
  as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

-- Before insert/update on every synced table: stamp synced_at, keep identity
-- columns immutable, and drop an update that is older than what is stored.
create or replace function public.sync_guard() returns trigger
  language plpgsql
  set search_path = ''
  as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    if new.updated_at < old.updated_at then
      new := old;
    end if;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Users (one row per auth user, created by trigger on sign-up)
-- ---------------------------------------------------------------------------

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  phone text,
  name text,
  time_zone text not null default 'Asia/Karachi',
  plan text not null default 'free',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_auth_user() returns trigger
  language plpgsql
  security definer
  set search_path = ''
  as $$
begin
  insert into public.users (id, email, phone) values (new.id, new.email, new.phone)
  on conflict (id) do nothing;
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- Global catalogues (read-only for users)
-- ---------------------------------------------------------------------------

create table public.banks (
  id text primary key,                         -- 'bop', 'hbl', …
  name text not null,
  short_name text not null,
  sms_sender_ids text[] not null default '{}', -- filled per bank once real samples exist
  brand_colour text,
  logo text
);

create table public.parser_templates (
  id uuid primary key default gen_random_uuid(),
  bank_id text not null references public.banks (id),
  kind text not null check (kind in ('sms', 'statement')),
  message_type text not null,
  version integer not null check (version > 0),
  rules jsonb not null,
  active boolean not null default true,
  unique (bank_id, kind, message_type, version)
);

-- System categories have user_id null and a fixed id (the app maps its own
-- category keys to these ids); users may add their own.
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  slug text not null,
  name text not null,
  icon text,
  colour text,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique nulls not distinct (user_id, slug)
);

-- ---------------------------------------------------------------------------
-- Card accounts and cards
-- ---------------------------------------------------------------------------

-- One credit limit and one bill; holds a primary card and any supplementaries.
create table public.card_accounts (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  bank_id text not null references public.banks (id),
  type text not null check (type in ('credit', 'debit')),
  nickname text,
  credit_limit_paisa bigint check (credit_limit_paisa >= 0),
  statement_day smallint check (statement_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  due_offset_days smallint check (due_offset_days between 0 and 60),
  reminder_offsets smallint[] not null default '{3,2,0}',
  splitwise_tracking boolean not null default false,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.cards (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  card_account_id uuid not null,
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  holder_name text not null,
  is_primary boolean not null default false,
  colour text not null,
  track_splitwise boolean not null default true,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (card_account_id, user_id) references public.card_accounts (id, user_id)
);

-- ---------------------------------------------------------------------------
-- Transactions, merchant rules, gaps, settlements
-- ---------------------------------------------------------------------------

create table public.transactions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  card_account_id uuid not null,
  card_id uuid not null,
  last4 text not null,
  amount_paisa bigint not null,
  owed_paisa bigint not null,
  currency text not null default 'PKR',
  direction text not null default 'debit' check (direction in ('debit', 'credit')),
  merchant_raw text not null,
  merchant_display text not null,
  category_id uuid references public.categories (id),
  city text,
  country text,
  txn_date date not null,
  received_at bigint not null,
  remaining_limit_paisa bigint,
  dedupe_hash text not null,
  source text not null check (source in ('sms', 'statement', 'manual')),
  statement_line_id uuid,
  splitwise_status text not null check (splitwise_status in ('pending', 'added', 'personal')),
  splitwise_expense_id text,
  note text,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (card_account_id, user_id) references public.card_accounts (id, user_id),
  foreign key (card_id, user_id) references public.cards (id, user_id)
);

create unique index transactions_dedupe on public.transactions (user_id, dedupe_hash) where deleted_at is null;
create index transactions_account_date on public.transactions (card_account_id, txn_date);

-- Replaces v1 merchant_aliases. user_id null = global rule (managed by us).
create table public.merchant_rules (
  id uuid primary key,
  user_id uuid default auth.uid() references public.users (id) on delete cascade,
  merchant_raw text not null,
  display_name text not null,
  category_id uuid references public.categories (id),
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now()
);

create unique index merchant_rules_raw on public.merchant_rules (user_id, merchant_raw) where deleted_at is null;

-- Remaining-limit chain gaps, now per card account.
create table public.gaps (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  card_account_id uuid not null,
  from_txn_id uuid not null,
  to_txn_id uuid not null,
  amount_paisa bigint not null,
  expected_paisa bigint not null,
  actual_paisa bigint not null,
  direction text not null check (direction in ('missing', 'limit_up')),
  resolution text not null check (resolution in ('open', 'manual_txn', 'payment', 'fee', 'refund', 'dismissed')),
  resolved_txn_id uuid,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  foreign key (card_account_id, user_id) references public.card_accounts (id, user_id),
  foreign key (from_txn_id, user_id) references public.transactions (id, user_id),
  foreign key (to_txn_id, user_id) references public.transactions (id, user_id),
  foreign key (resolved_txn_id, user_id) references public.transactions (id, user_id)
);

create unique index gaps_pair on public.gaps (user_id, from_txn_id, to_txn_id) where deleted_at is null;

-- v1 "Settle cycle" for a supplementary card (Splitwise tracking carries over).
create table public.settlements (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  card_id uuid not null,
  cycle_end date not null,
  owed_paisa bigint not null,
  received_paisa bigint not null,
  received_on date not null,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  foreign key (card_id, user_id) references public.cards (id, user_id)
);

create unique index settlements_cycle on public.settlements (user_id, card_id, cycle_end) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Bills, statements, reminders (filled from phases 3–4)
-- ---------------------------------------------------------------------------

create table public.statements (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  card_account_id uuid not null,
  month date not null check (extract(day from month) = 1),
  file_key text,
  sha256 text,
  parser_version integer,
  parsed_summary jsonb,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (card_account_id, user_id) references public.card_accounts (id, user_id)
);

create unique index statements_month on public.statements (user_id, card_account_id, month) where deleted_at is null;

create table public.statement_lines (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  statement_id uuid not null,
  line_date date not null,
  description text not null,
  amount_paisa bigint not null,
  matched_transaction_id uuid,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (statement_id, user_id) references public.statements (id, user_id),
  foreign key (matched_transaction_id, user_id) references public.transactions (id, user_id)
);

alter table public.transactions
  add foreign key (statement_line_id, user_id) references public.statement_lines (id, user_id);

create table public.bills (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  card_account_id uuid not null,
  statement_id uuid,
  period_start date,
  period_end date,
  statement_date date,
  due_date date not null,
  total_due_paisa bigint,
  min_due_paisa bigint,
  status text not null default 'unpaid' check (status in ('unpaid', 'partly_paid', 'paid')),
  paid_paisa bigint,
  paid_at bigint,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (card_account_id, user_id) references public.card_accounts (id, user_id),
  foreign key (statement_id, user_id) references public.statements (id, user_id)
);

-- Runs after sync_guard (triggers fire in name order): once a bill is paid on
-- any device, a conflicting write can't make it unpaid again.
create or replace function public.bill_paid_wins() returns trigger
  language plpgsql
  set search_path = ''
  as $$
begin
  if old.status = 'paid' and new.status <> 'paid' then
    new.status := 'paid';
    new.paid_paisa := old.paid_paisa;
    new.paid_at := old.paid_at;
  end if;
  return new;
end
$$;

create table public.reminders (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  bill_id uuid not null,
  fire_at timestamptz not null,
  kind text not null check (kind in ('statement_ready', 'due_soon', 'due_today', 'overdue')),
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled')),
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  foreign key (bill_id, user_id) references public.bills (id, user_id)
);

-- ---------------------------------------------------------------------------
-- Devices and subscriptions
-- ---------------------------------------------------------------------------

create table public.devices (
  id uuid primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  platform text not null check (platform in ('android', 'web')),
  push_token text,
  last_seen timestamptz,
  created_at bigint not null default public.now_ms(),
  updated_at bigint not null default public.now_ms(),
  deleted_at bigint,
  synced_at timestamptz not null default now()
);

-- Written only by the server (store webhooks, service role); users can read theirs.
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  plan text not null,
  store text not null check (store in ('play', 'web')),
  status text not null,
  renews_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Triggers on synced tables
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'card_accounts', 'cards', 'transactions', 'merchant_rules', 'gaps',
    'settlements', 'statements', 'statement_lines', 'bills', 'reminders', 'devices'
  ] loop
    execute format(
      'create trigger a_sync_guard before insert or update on public.%I for each row execute function public.sync_guard()',
      t
    );
    execute format('create index %I on public.%I (user_id, synced_at, id)', t || '_pull', t);
  end loop;
end
$$;

create trigger b_bill_paid_wins before update on public.bills
  for each row execute function public.bill_paid_wins();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.users enable row level security;
alter table public.banks enable row level security;
alter table public.parser_templates enable row level security;
alter table public.categories enable row level security;
alter table public.card_accounts enable row level security;
alter table public.cards enable row level security;
alter table public.transactions enable row level security;
alter table public.merchant_rules enable row level security;
alter table public.gaps enable row level security;
alter table public.settlements enable row level security;
alter table public.statements enable row level security;
alter table public.statement_lines enable row level security;
alter table public.bills enable row level security;
alter table public.reminders enable row level security;
alter table public.devices enable row level security;
alter table public.subscriptions enable row level security;

-- Nothing is reachable without signing in.
revoke all on all tables in schema public from anon;
-- No hard deletes, truncates or schema-level privileges for signed-in users;
-- deletes are soft (deleted_at).
revoke delete, truncate, references, trigger on all tables in schema public from authenticated;

-- Users: read your own profile; change only name and time zone (never plan).
create policy users_select_own on public.users for select to authenticated using (id = (select auth.uid()));
create policy users_update_own on public.users for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke insert, update on public.users from authenticated;
grant update (name, time_zone) on public.users to authenticated;

-- Catalogues: read-only.
revoke insert, update on public.banks, public.parser_templates from authenticated;
create policy banks_read on public.banks for select to authenticated using (true);
create policy parser_templates_read on public.parser_templates for select to authenticated using (active);

-- Categories and merchant rules: global rows readable, own rows read/write.
create policy categories_read on public.categories for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy categories_insert_own on public.categories for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy categories_update_own on public.categories for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy merchant_rules_read on public.merchant_rules for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
create policy merchant_rules_insert_own on public.merchant_rules for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy merchant_rules_update_own on public.merchant_rules for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Every other user-owned table: own rows only, for select, insert and update.
do $$
declare
  t text;
begin
  foreach t in array array[
    'card_accounts', 'cards', 'transactions', 'gaps', 'settlements', 'statements',
    'statement_lines', 'bills', 'reminders', 'devices'
  ] loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))',
      t || '_select_own', t
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))',
      t || '_insert_own', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_update_own', t
    );
  end loop;
end
$$;

-- Subscriptions: read your own; only the server writes them.
revoke insert, update on public.subscriptions from authenticated;
create policy subscriptions_select_own on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Soft delete in one call
-- ---------------------------------------------------------------------------

-- Marks rows deleted, each at the time it was deleted on the device (so an
-- offline delete doesn't beat a newer edit from another device; sync_guard
-- drops it). Runs with the caller's rights: row-level security applies.
create or replace function public.soft_delete(p_table text, p_ids uuid[], p_deleted_at bigint[]) returns void
  language plpgsql
  security invoker
  set search_path = ''
  as $$
begin
  if p_table not in ('card_accounts', 'cards', 'transactions', 'merchant_rules', 'gaps', 'settlements',
                     'statements', 'statement_lines', 'bills', 'reminders', 'devices') then
    raise exception 'soft_delete: % is not a synced table', p_table;
  end if;
  execute format(
    'update public.%I as t set deleted_at = d.at, updated_at = d.at
       from unnest($1, $2) as d(id, at) where t.id = d.id',
    p_table
  ) using p_ids, p_deleted_at;
end
$$;

revoke execute on function public.soft_delete(text, uuid[], bigint[]) from public, anon;
grant execute on function public.soft_delete(text, uuid[], bigint[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Seed data
-- ---------------------------------------------------------------------------

-- Launch banks (PLAN-v2.md). Sender IDs and colours are added with each bank's
-- parser, from real samples only.
insert into public.banks (id, name, short_name) values
  ('bop', 'The Bank of Punjab', 'BOP'),
  ('hbl', 'HBL', 'HBL'),
  ('askari', 'Askari Bank', 'Askari'),
  ('meezan', 'Meezan Bank', 'Meezan'),
  ('ubl', 'UBL', 'UBL'),
  ('mcb', 'MCB Bank', 'MCB'),
  ('alfalah', 'Bank Alfalah', 'Alfalah');

-- System categories with fixed ids (src/app/sync/categories.ts uses the same ids).
-- PLAN-v2.md's list, plus "Bank fees" for v1's fee charges.
insert into public.categories (id, user_id, slug, name) values
  ('00000000-0000-4000-8000-000000000001', null, 'food', 'Food'),
  ('00000000-0000-4000-8000-000000000002', null, 'groceries', 'Groceries'),
  ('00000000-0000-4000-8000-000000000003', null, 'fuel', 'Fuel'),
  ('00000000-0000-4000-8000-000000000004', null, 'health', 'Health'),
  ('00000000-0000-4000-8000-000000000005', null, 'shopping', 'Shopping'),
  ('00000000-0000-4000-8000-000000000006', null, 'bills', 'Bills & utilities'),
  ('00000000-0000-4000-8000-000000000007', null, 'travel', 'Travel'),
  ('00000000-0000-4000-8000-000000000008', null, 'cash', 'Cash'),
  ('00000000-0000-4000-8000-000000000009', null, 'other', 'Other'),
  ('00000000-0000-4000-8000-00000000000a', null, 'fees', 'Bank fees');
