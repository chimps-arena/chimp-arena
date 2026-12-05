/**
 * Affiliate progress (devlog #21), server only. Read-only: works out what
 * an affiliate has earned from the records that already exist - who they
 * brought in (referrals, migration 0043) and what those wallets bought on
 * first sale (nft_mint_claims, property_mint_claims).
 *
 * Nothing here moves $CHIMP. Affiliates are paid inside the
 * purchase transaction (lib/affiliate-split.ts, migration 0046) and that
 * shows up here as paidChimp; anything else earned is paid by Astro Corp
 * by hand from these numbers.
 */
import type { supabaseAdmin } from "@/lib/supabase/server";
import { CHIMP_DECIMALS, mintPriceBaseAt } from "@/lib/chain/mint-config";

type Db = ReturnType<typeof supabaseAdmin>;

/** Affiliate's share of a first sale, in basis points (10%). */
export const AFFILIATE_BASIS_POINTS = 1000;

export interface AffiliateSale {
  kind: "chimp" | "property";
  label: string;
  priceChimp: number;
  commissionChimp: number;
  createdAt: string;
}

export interface AffiliateSummary {
  ratePercent: number;
  /** Players who signed up through this affiliate's link. */
  referred: number;
  /** Of those, how many have bought at least one NFT. */
  buyers: number;
  sales: number;
  salesChimp: number;
  earnedChimp: number;
  /** Commissions are paid inside the purchase (true unless paused by Astro Corp). */
  approved: boolean;
  /** Already paid on-chain, inside purchase transactions. */
  paidChimp: number;
  recent: AffiliateSale[];
}

const commission = (priceChimp: number) => (priceChimp * AFFILIATE_BASIS_POINTS) / 10_000;

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Auto-pay status + on-chain payouts. Both read as "none" until migration 0046 is run. */
async function payoutState(db: Db, wallet: string): Promise<{ approved: boolean; paidChimp: number }> {
  try {
    const [approved, paid] = await Promise.all([
      db.from("affiliates").select("approved").eq("wallet", wallet).maybeSingle(),
      db.from("affiliate_splits").select("amount_base").eq("affiliate_wallet", wallet).not("paid_at", "is", null),
    ]);
    const paidBase = (paid.data ?? []).reduce((sum, r) => sum + BigInt(r.amount_base), 0n);
    return {
      // Everyone is paid automatically unless Astro Corp has paused them;
      // an error here means migration 0046 isn't in, so nothing auto-pays.
      approved: !approved.error && approved.data?.approved !== false,
      paidChimp: Number(paidBase / 10n ** BigInt(CHIMP_DECIMALS - 2)) / 100,
    };
  } catch {
    return { approved: false, paidChimp: 0 };
  }
}

export async function affiliateSummary(db: Db, wallet: string): Promise<AffiliateSummary> {
  const { data: referrals, error } = await db
    .from("referrals")
    .select("referred_wallet, created_at")
    .eq("referrer_wallet", wallet)
    .limit(5000);
  if (error) throw new Error(error.message);

  // Only purchases made after the referral was recorded count.
  const since = new Map<string, number>();
  for (const r of referrals ?? []) since.set(r.referred_wallet, Date.parse(r.created_at));
  // Guests can't buy, so they never need looking up.
  const buyersToCheck = [...since.keys()].filter((w) => !w.startsWith("guest_"));

  const sales: (AffiliateSale & { wallet: string })[] = [];
  for (const group of chunks(buyersToCheck, 200)) {
    const [mints, props] = await Promise.all([
      db
        .from("nft_mint_claims")
        .select("wallet, mint_number, created_at")
        .in("wallet", group)
        .neq("asset_address", "pending"),
      db
        .from("property_mint_claims")
        .select("wallet, created_at, properties(name, price_chimp)")
        .in("wallet", group)
        .neq("asset_address", "pending"),
    ]);
    if (mints.error) throw new Error(mints.error.message);
    if (props.error) throw new Error(props.error.message);

    for (const m of mints.data ?? []) {
      const priceChimp = Number(mintPriceBaseAt(m.created_at) / 10n ** BigInt(CHIMP_DECIMALS));
      sales.push({
        wallet: m.wallet,
        kind: "chimp",
        label: m.mint_number ? `Astrochimp #${m.mint_number}` : "Astrochimp",
        priceChimp,
        commissionChimp: commission(priceChimp),
        createdAt: m.created_at,
      });
    }
    for (const p of props.data ?? []) {
      // Supabase types a to-one join as an array or an object depending on
      // the generated schema - accept both.
      const joined = p.properties as unknown;
      const property = (Array.isArray(joined) ? joined[0] : joined) as
        | { name?: string; price_chimp?: number }
        | null
        | undefined;
      const priceChimp = property?.price_chimp ?? 0;
      sales.push({
        wallet: p.wallet,
        kind: "property",
        label: property?.name ?? "Property",
        priceChimp,
        commissionChimp: commission(priceChimp),
        createdAt: p.created_at,
      });
    }
  }

  const counted = sales
    .filter((s) => Date.parse(s.createdAt) >= (since.get(s.wallet) ?? Infinity))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return {
    ...(await payoutState(db, wallet)),
    ratePercent: AFFILIATE_BASIS_POINTS / 100,
    referred: since.size,
    buyers: new Set(counted.map((s) => s.wallet)).size,
    sales: counted.length,
    salesChimp: counted.reduce((sum, s) => sum + s.priceChimp, 0),
    earnedChimp: counted.reduce((sum, s) => sum + s.commissionChimp, 0),
    // The buyer's wallet stays out of the response - the affiliate sees
    // what was bought, not who bought it.
    recent: counted.slice(0, 10).map((s) => ({
      kind: s.kind,
      label: s.label,
      priceChimp: s.priceChimp,
      commissionChimp: s.commissionChimp,
      createdAt: s.createdAt,
    })),
  };
}
