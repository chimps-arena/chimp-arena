/**
 * Server-only. The affiliate's 10% paid inside the purchase transaction
 * (devlog #21, migration 0046).
 *
 * Every player is an affiliate: no approval step. Prepare routes call
 * stageAffiliateSplit() and, if it returns a split,
 * build the payment as two transfers: price minus commission to Astro
 * Corp, commission to the affiliate. Confirm routes call
 * stagedAffiliateSplit() + checkPayment() to accept exactly that shape,
 * then markAffiliatePaid().
 *
 * Rule for everything here: when in any doubt, no split. A purchase with
 * no staged split pays Astro Corp in full exactly as before, so a missing
 * migration, a database hiccup or an RPC failure can cost an affiliate a
 * commission (Astro Corp can pay it by hand) but can never break a sale.
 * A split is only built AFTER its row is saved, because confirm rejects a
 * 90% payment it has no record of.
 */
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { publicKey as umiPublicKey, type Umi } from "@metaplex-foundation/umi";
import { findAssociatedTokenPda } from "@metaplex-foundation/mpl-toolbox";
import { ASTRO_CORP_WALLET, CHIMP_DECIMALS, CHIMP_MINT } from "@/lib/chain/mint-config";
import { AFFILIATE_BASIS_POINTS } from "@/lib/affiliate-server";
import type { supabaseAdmin } from "@/lib/supabase/server";

type Db = ReturnType<typeof supabaseAdmin>;

/** Most an affiliate can be paid automatically per rolling 24 hours, in
 *  whole $CHIMP. Purchases past it pay Astro Corp in full. */
export const AFFILIATE_DAILY_CAP_CHIMP = 250_000;
const DAILY_CAP_BASE = BigInt(AFFILIATE_DAILY_CAP_CHIMP) * 10n ** BigInt(CHIMP_DECIMALS);

export interface AffiliateSplit {
  wallet: string;
  amountBase: bigint;
}

/** Off switch, no deploy needed: set AFFILIATE_SPLIT=off in the host's env. */
const switchedOff = () => (process.env.AFFILIATE_SPLIT ?? "").toLowerCase() === "off";

/**
 * Decide whether this purchase pays an affiliate, and save that decision.
 * Returns null (pay Astro Corp in full) unless every check passes.
 */
export async function stageAffiliateSplit(
  db: Db,
  umi: Umi,
  purchase: { buyer: string; assetAddress: string; kind: "chimp" | "property"; priceBase: bigint },
): Promise<AffiliateSplit | null> {
  if (switchedOff()) return null;
  try {
    const { data: referral } = await db
      .from("referrals")
      .select("referrer_wallet")
      .eq("referred_wallet", purchase.buyer)
      .maybeSingle();
    const affiliate = referral?.referrer_wallet as string | undefined;
    if (!affiliate || affiliate === purchase.buyer || affiliate === ASTRO_CORP_WALLET) return null;

    // Open to every player (founder's call, 2026-12-05). public.affiliates
    // is now only a block list: a row with approved = false pauses that
    // wallet's automatic payouts.
    const { data: listed, error: listedErr } = await db
      .from("affiliates")
      .select("approved")
      .eq("wallet", affiliate)
      .maybeSingle();
    if (listedErr || listed?.approved === false) return null;

    const amountBase = (purchase.priceBase * BigInt(AFFILIATE_BASIS_POINTS)) / 10_000n;
    if (amountBase <= 0n) return null;

    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const { data: paid, error: paidErr } = await db
      .from("affiliate_splits")
      .select("amount_base")
      .eq("affiliate_wallet", affiliate)
      .gte("paid_at", dayAgo);
    if (paidErr) return null;
    const paidToday = (paid ?? []).reduce((sum, r) => sum + BigInt(r.amount_base), 0n);
    if (paidToday + amountBase > DAILY_CAP_BASE) return null;

    // The transfer fails if the affiliate has no $CHIMP token account, and
    // creating one would cost the buyer SOL - so they must already have it.
    const ata = findAssociatedTokenPda(umi, {
      mint: umiPublicKey(CHIMP_MINT),
      owner: umiPublicKey(affiliate),
    });
    if (!(await umi.rpc.accountExists(ata[0]))) return null;

    const { error: saveErr } = await db.from("affiliate_splits").insert({
      asset_address: purchase.assetAddress,
      affiliate_wallet: affiliate,
      buyer_wallet: purchase.buyer,
      kind: purchase.kind,
      amount_base: amountBase.toString(),
    });
    if (saveErr) return null;

    return { wallet: affiliate, amountBase };
  } catch (e) {
    console.error("affiliate split: staging failed, paying Astro Corp in full", e);
    return null;
  }
}

/**
 * The split saved for this NFT's purchase, if prepare built one.
 *
 * The buyer picks the NFT's address, so a saved row is only honoured for
 * the purchase it was saved for: same buyer, same kind of purchase, and
 * not already used by a different transaction. Without this a buyer could
 * stage a big split on an expensive property, then reuse that NFT address
 * on a cheap purchase and send most of the price to their own second
 * wallet. checkPayment() also refuses any split above the 10%.
 */
export async function stagedAffiliateSplit(
  db: Db,
  purchase: { assetAddress: string; buyer: string; kind: "chimp" | "property"; signature: string },
): Promise<AffiliateSplit | null> {
  try {
    const { data } = await db
      .from("affiliate_splits")
      .select("affiliate_wallet, amount_base, tx_signature")
      .eq("asset_address", purchase.assetAddress)
      .eq("buyer_wallet", purchase.buyer)
      .eq("kind", purchase.kind)
      .maybeSingle();
    if (!data) return null;
    if (data.tx_signature && data.tx_signature !== purchase.signature) return null;
    if (data.affiliate_wallet === purchase.buyer) return null;
    return { wallet: data.affiliate_wallet, amountBase: BigInt(data.amount_base) };
  } catch {
    return null;
  }
}

/** Total $CHIMP base units this transaction moved from one token account to another. */
function transferred(tx: ParsedTransactionWithMeta, source: string, destination: string): bigint {
  let total = 0n;
  for (const ix of tx.transaction.message.instructions) {
    if (!("parsed" in ix) || ix.program !== "spl-token") continue;
    const parsed = ix.parsed as { type?: string; info?: Record<string, unknown> };
    if (parsed.type !== "transfer" && parsed.type !== "transferChecked") continue;
    const info = parsed.info ?? {};
    if (info.destination !== destination || info.source !== source) continue;
    total += BigInt(
      (info.tokenAmount as { amount?: string } | undefined)?.amount ?? (info.amount as string | undefined) ?? "0",
    );
  }
  return total;
}

/**
 * Did this transaction pay for the purchase? Either Astro Corp got the
 * full price, or - only when a split was staged for it - Astro Corp got
 * the price minus the commission AND the staged affiliate got the
 * commission. Nothing in the transaction is trusted beyond that.
 */
export function checkPayment(
  tx: ParsedTransactionWithMeta,
  buyer: string,
  priceBase: bigint,
  staged: AffiliateSplit | null,
): { paid: boolean; affiliatePaid: boolean } {
  // Never trust the saved amount on its own: the affiliate's share of THIS
  // price can't be more than the 10%, whatever the row says.
  const maxShare = (priceBase * BigInt(AFFILIATE_BASIS_POINTS)) / 10_000n;
  const split = staged && staged.amountBase > 0n && staged.amountBase <= maxShare ? staged : null;
  const mint = new PublicKey(CHIMP_MINT);
  const ataOf = (owner: string) => getAssociatedTokenAddressSync(mint, new PublicKey(owner)).toBase58();
  const buyerAta = ataOf(buyer);
  const toAstro = transferred(tx, buyerAta, ataOf(ASTRO_CORP_WALLET));
  const toAffiliate = split ? transferred(tx, buyerAta, ataOf(split.wallet)) : 0n;
  const affiliatePaid = !!split && toAffiliate >= split.amountBase;

  if (toAstro >= priceBase) return { paid: true, affiliatePaid };
  if (split && affiliatePaid && toAstro >= priceBase - split.amountBase) return { paid: true, affiliatePaid };
  return { paid: false, affiliatePaid: false };
}

/** Record that the staged commission really landed. Never throws. */
export async function markAffiliatePaid(db: Db, assetAddress: string, signature: string): Promise<void> {
  try {
    const { error } = await db
      .from("affiliate_splits")
      .update({ tx_signature: signature, paid_at: new Date().toISOString() })
      .eq("asset_address", assetAddress)
      .is("tx_signature", null);
    if (error) console.error("affiliate split: marking paid failed", { assetAddress, signature }, error);
  } catch (e) {
    console.error("affiliate split: marking paid failed", { assetAddress, signature }, e);
  }
}
