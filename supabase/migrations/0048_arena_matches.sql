-- ==========================================================================
-- Astrochimpz - migration 0048: Arena match results and Glory
-- Run in the Supabase SQL editor BEFORE deploying. Safe to re-run.
--
-- One row for every Arena match a player with an account finishes. The game
-- server reports the match (signed; see app/api/astroworld/matches), and the
-- site works out the Glory it was worth (shared/src/glory.ts) and stores it
-- here. Glory is status only: it buys nothing and pays nothing, and is kept
-- apart from XP so it never touches Gold or the weekly rewards.
--
-- A player's totals and the Arena leaderboard are read from the view below.
-- If this table ever gets big enough for that to be slow, replace the view
-- with a totals table kept up to date on insert; nothing else needs to change.
-- Server-only: no browser reads or writes these.
-- ==========================================================================

create table if not exists public.arena_matches (
  id          bigint generated always as identity primary key,
  -- the game server's id for the match; one row per player per match
  match_id    text not null,
  wallet      text not null references public.players(wallet) on delete cascade,
  ended_at    timestamptz not null,
  -- the UTC day it ended on: daily challenges are counted per day
  day         date not null,
  place       smallint not null check (place between 1 and 8),
  fighters    smallint not null check (fighters between 1 and 8),
  kills       smallint not null check (kills >= 0),
  deaths      smallint not null check (deaths >= 0),
  best_streak smallint not null default 0 check (best_streak >= 0),
  headshots   smallint not null default 0 check (headshots >= 0),
  -- everything this match earned: the match itself plus any daily challenge it completed
  glory       integer not null check (glory >= 0),
  -- ids of the daily challenges this match completed
  challenges  text[] not null default '{}',
  created_at  timestamptz not null default now(),
  unique (match_id, wallet)
);

create index if not exists arena_matches_wallet_day_idx on public.arena_matches (wallet, day);

alter table public.arena_matches enable row level security;
revoke all on public.arena_matches from anon, authenticated;

create or replace view public.arena_standings
with (security_invoker = true) as
select
  wallet,
  sum(glory)::integer                                        as glory,
  count(*)::integer                                          as matches,
  (count(*) filter (where place = 1 and kills > 0))::integer as wins,
  sum(kills)::integer                                        as kills,
  sum(deaths)::integer                                       as deaths,
  max(best_streak)::integer                                  as best_streak,
  max(kills)::integer                                        as best_kills,
  max(ended_at)                                              as last_match_at
from public.arena_matches
group by wallet;

revoke all on public.arena_standings from anon, authenticated;
