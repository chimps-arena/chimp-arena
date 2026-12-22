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

-- --------------------------------------------------------------------------
-- affiliate_report: one row per affiliate, for the team to read in the
-- Supabase Table Editor (open "affiliate_report"). Every player already has
-- a link (players.ref_code, migration 0043); a player shows up here once
-- someone has signed up through it, or once they are on the approved list.
--
--   wallet / handle / link   who they are and the link they share
--   auto_pay                 on the approved list (paid inside the purchase)
--   referred / buyers / sales
--   earned_chimp             10% of their referred pilots' first-sale purchases
--   paid_chimp               already paid on-chain by the automatic split
--   owed_chimp               earned minus paid - what is left to pay by hand
--
-- To approve someone from the link they sent you (the code is the last
-- part of astrochimpz.com/p/<code>):
--   insert into public.affiliates (wallet, note)
--   select wallet, 'who this is' from public.players where ref_code = '<code>';
--
-- The 10%, the mint price and its 2026-11-01 change, and $CHIMP's 9
-- decimals mirror lib/affiliate-server.ts and lib/chain/mint-config.ts.
-- --------------------------------------------------------------------------
create or replace view public.affiliate_report
with (security_invoker = true) as
with sales as (
  select r.referrer_wallet,
         m.wallet as buyer,
         (case when m.created_at < timestamptz '2026-11-01 12:58:00+00' then 1000 else 10000 end)::numeric as price_chimp
    from public.referrals r
    join public.nft_mint_claims m
      on m.wallet = r.referred_wallet
     and m.created_at >= r.created_at
     and m.asset_address <> 'pending'
  union all
  select r.referrer_wallet,
         c.wallet as buyer,
         pr.price_chimp::numeric as price_chimp
    from public.referrals r
    join public.property_mint_claims c
      on c.wallet = r.referred_wallet
     and c.created_at >= r.created_at
     and c.asset_address <> 'pending'
    join public.properties pr on pr.id = c.property_id
),
sale_totals as (
  select referrer_wallet,
         count(*) as sales,
         count(distinct buyer) as buyers,
         sum(price_chimp) as sales_chimp
    from sales
   group by referrer_wallet
),
ref_totals as (
  select referrer_wallet, count(*) as referred, max(created_at) as last_referral
    from public.referrals
   group by referrer_wallet
),
paid as (
  select affiliate_wallet, sum(amount_base::numeric) / 1000000000 as paid_chimp
    from public.affiliate_splits
   where paid_at is not null
   group by affiliate_wallet
),
everyone as (
  select referrer_wallet as wallet from ref_totals
  union
  select wallet from public.affiliates
)
select e.wallet,
       p.handle,
       'https://astrochimpz.com/p/' || p.ref_code as link,
       coalesce(a.approved, false) as auto_pay,
       a.note,
       coalesce(rt.referred, 0) as referred,
       coalesce(st.buyers, 0) as buyers,
       coalesce(st.sales, 0) as sales,
       coalesce(st.sales_chimp, 0) as sales_chimp,
       coalesce(st.sales_chimp, 0) * 0.10 as earned_chimp,
       coalesce(pd.paid_chimp, 0) as paid_chimp,
       greatest(coalesce(st.sales_chimp, 0) * 0.10 - coalesce(pd.paid_chimp, 0), 0) as owed_chimp,
       rt.last_referral
  from everyone e
  left join public.players p on p.wallet = e.wallet
  left join public.affiliates a on a.wallet = e.wallet
  left join ref_totals rt on rt.referrer_wallet = e.wallet
  left join sale_totals st on st.referrer_wallet = e.wallet
  left join paid pd on pd.affiliate_wallet = e.wallet
 order by earned_chimp desc, referred desc;

revoke all on public.affiliate_report from anon, authenticated;
