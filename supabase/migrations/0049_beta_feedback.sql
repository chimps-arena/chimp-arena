-- ==========================================================================
-- Astrochimpz - migration 0049: beta feedback
-- Run in the Supabase SQL editor BEFORE deploying. Safe to re-run.
--
-- What players tell us from the Feedback button inside Astroworld
-- (app/api/astroworld/feedback). Read it in the Supabase table view, newest
-- first. Server-only: no browser reads or writes this table directly.
-- ==========================================================================

create table if not exists public.beta_feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  -- who sent it, when they were signed in (kept if the account is later removed)
  wallet      text references public.players(wallet) on delete set null,
  handle      text,
  message     text not null check (char_length(message) between 3 and 2000),
  -- optional: where the founders can reach them (X, Telegram, email)
  contact     text check (contact is null or char_length(contact) <= 120),
  -- where in the game they were, and on what kind of device
  context     jsonb not null default '{}'::jsonb
);

create index if not exists beta_feedback_created_idx on public.beta_feedback (created_at desc);

alter table public.beta_feedback enable row level security;
revoke all on public.beta_feedback from anon, authenticated;
