-- ==========================================================================
-- CHIMP Arena - migration 0047: affiliate auto-pay is open to every player
-- Run in the Supabase SQL editor AFTER 0046. Safe to re-run.
--
-- Founder's call (2026-12-05): no approval step - any player whose link
-- brings in a buyer is paid their 10% inside the purchase transaction
-- (lib/affiliate-split.ts). public.affiliates stays, but only as a block
-- list. To pause one wallet's automatic payouts:
--   insert into public.affiliates (wallet, approved, note)
--   values ('<wallet>', false, 'why')
--   on conflict (wallet) do update set approved = false, note = excluded.note;
-- To un-pause: update public.affiliates set approved = true where wallet = '<wallet>';
--
-- This only changes what the auto_pay column of affiliate_report shows
-- (true unless paused). The site already behaves this way without it.
-- ==========================================================================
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
       coalesce(a.approved, true) as auto_pay,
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
