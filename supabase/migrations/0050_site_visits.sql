-- ==========================================================================
-- Astrochimpz - migration 0050: site visits
-- Run in the Supabase SQL editor BEFORE deploying. Safe to re-run.
--
-- The site's own visitor count (devlog #20), written by app/api/visit and
-- read on /devlog/analytics. No cookies and no IP addresses: one row per
-- visitor per UTC day, where the visitor is a one-way code the server works
-- out from the day, a salt that changes every day, the IP address and the
-- browser's name (lib/analytics/visitor.ts). The same person gets a
-- different code the next day, so a row says "someone came on this day" and
-- nothing more. Server-only: no browser reads or writes this directly.
-- ==========================================================================

create table if not exists public.site_visits (
  day           date not null,
  visitor_hash  text not null check (char_length(visitor_hash) <= 64),
  primary key (day, visitor_hash)
);

-- An earlier draft of this counter (migration 0045 on the feat/team-stats
-- branch, which was never merged) was run on the live database and left an
-- EMPTY site_visits table whose column is called "visitor". Rename it, so
-- both histories end with the same table. Its two extra columns (views,
-- first_path) are not used any more and are harmless: one has a default, the
-- other may be empty.
do $$
begin
  if exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'site_visits' and column_name = 'visitor')
     and not exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'site_visits' and column_name = 'visitor_hash')
  then
    alter table public.site_visits rename column visitor to visitor_hash;
  end if;
end $$;

-- Also left by that draft and used by nothing; remove them by hand if you like:
--   drop function if exists public.record_visit(date, text, text);
--   drop table if exists public.site_page_views;

alter table public.site_visits enable row level security;
-- No policies: service-role only (it bypasses RLS).
revoke all on public.site_visits from anon, authenticated;

-- Visitors per day, so the analytics page reads one short row per day
-- instead of every visit.
create or replace view public.site_visits_daily
with (security_invoker = true) as
select
  day,
  count(*)::integer as visitors
from public.site_visits
group by day;

revoke all on public.site_visits_daily from anon, authenticated;
