-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Only the site's own server can use these tables; browsers are shut out.
create table if not exists public.libraries (
  id text primary key,               -- hash of the private link
  username text,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);
create index if not exists libraries_checked on public.libraries (checked_at);

create table if not exists public.films (
  id text primary key,
  data jsonb not null,
  saved_at timestamptz not null default now()
);

alter table public.libraries enable row level security;
alter table public.films enable row level security;
revoke all on public.libraries, public.films from anon, authenticated;
grant select, insert, update, delete on public.libraries, public.films to service_role;
