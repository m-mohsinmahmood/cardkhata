-- The parts of a Supabase database our migrations rely on, for running them in
-- PGlite (Postgres in WASM) in tests. Mirrors Supabase: roles anon /
-- authenticated / service_role, default table privileges for them, and
-- auth.uid() reading the JWT subject from request.jwt.claim.sub.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key,
  email text,
  phone text
);

create function auth.uid() returns uuid
  language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
