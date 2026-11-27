-- ==========================================================================
-- CHIMP Arena - migration 0045: analytics (visits + Astro Corp income)
-- Run in the Supabase SQL editor BEFORE deploying. Safe to re-run.
--
-- Devlog #20, the team stats page (/devlog/stats).
--
-- Visits: counted without cookies. The server stores a one-way daily hash
-- of (secret, day, IP, browser) - never the IP itself - so a visitor is
-- "unique" within one UTC day and can't be followed across days.
--
-- Income: every $CHIMP transfer into Astro Corp's token account, read from
-- the chain and labelled by its payment memo (ASTROMINT, ASTROLAND, ...).
-- A cache of what's on-chain; it can be rebuilt by deleting the rows.
-- ==========================================================================

create table if not exists public.site_visits (
  day         date not null,
  visitor     text not null check (length(visitor) <= 64),
  views       integer not null default 1,
  first_path  text,
  primary key (day, visitor)
);

create table if not exists public.site_page_views (
  day    date not null,
  path   text not null check (length(path) <= 200),
  views  integer not null default 0,
  primary key (day, path)
);

create or replace function public.record_visit(p_day date, p_visitor text, p_path text)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.site_visits (day, visitor, first_path)
    values (p_day, p_visitor, p_path)
    on conflict (day, visitor) do update set views = site_visits.views + 1;
  insert into public.site_page_views (day, path, views)
    values (p_day, p_path, 1)
    on conflict (day, path) do update set views = site_page_views.views + 1;
$$;

revoke all on function public.record_visit(date, text, text) from public, anon, authenticated;

create table if not exists public.chimp_income (
  signature    text primary key,
  block_time   timestamptz not null,
  source       text not null,           -- mints | properties | marketplace | renames | permits | tools | other
  memo         text,
  payer        text,
  amount_base  numeric not null          -- change in Astro Corp's CHIMP balance (base units; negative = sent out)
);
create index if not exists chimp_income_time_idx on public.chimp_income (block_time);

alter table public.site_visits enable row level security;
alter table public.site_page_views enable row level security;
alter table public.chimp_income enable row level security;
revoke all on public.site_visits, public.site_page_views, public.chimp_income from anon, authenticated;
