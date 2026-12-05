-- ==========================================================================
-- CHIMP Arena - migration 0046: affiliate 10% paid inside the purchase
-- Run in the Supabase SQL editor. Safe to re-run. The site keeps working
-- without it - purchases just pay Astro Corp in full, as before.
--
-- Devlog #21. When a buyer was brought in by an APPROVED affiliate
-- (public.affiliates), app/api/mint/prepare and app/api/land/prepare build
-- the purchase transaction with two payments: 90% to Astro Corp and 10%
-- straight to the affiliate. See lib/affiliate-split.ts.
--
-- affiliates        the approved list. Nobody is paid automatically until
--                   their wallet is added here:
--                     insert into public.affiliates (wallet, note)
--                     values ('<wallet address>', 'who this is');
--                   Set approved = false to pause one without losing history.
-- affiliate_splits  one row per purchase transaction that was BUILT with a
--                   split, keyed by the new NFT's address. tx_signature is
--                   filled in once the purchase is verified on-chain - rows
--                   where it is null were never paid (buyer closed the
--                   wallet popup). amount_base is $CHIMP base units, kept
--                   as text so no precision is lost.
-- ==========================================================================

create table if not exists public.affiliates (
  wallet      text primary key,
  approved    boolean not null default true,
  note        text,
  created_at  timestamptz not null default now()
);

create table if not exists public.affiliate_splits (
  asset_address     text primary key,
  affiliate_wallet  text not null,
  buyer_wallet      text not null,
  kind              text not null check (kind in ('chimp', 'property')),
  amount_base       text not null check (amount_base ~ '^[0-9]+$'),
  tx_signature      text unique,
  paid_at           timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists affiliate_splits_affiliate_idx
  on public.affiliate_splits (affiliate_wallet, paid_at);

alter table public.affiliates enable row level security;
alter table public.affiliate_splits enable row level security;
-- No policies: service-role only (it bypasses RLS).
revoke all on public.affiliates from anon, authenticated;
revoke all on public.affiliate_splits from anon, authenticated;
