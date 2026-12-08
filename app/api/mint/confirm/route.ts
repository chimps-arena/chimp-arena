import { NextResponse, after } from "next/server";
import { Connection, clusterApiUrl } from "@solana/web3.js";
import { PUBLIC_ENV } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/server";
import { moveIntoCollection } from "@/lib/chain/collection-join";
import { verifyCreatedAsset } from "@/lib/chain/verify-created-asset";
import { settleDraws } from "@/lib/chain/milestone";
import { checkPayment, markAffiliatePaid, stagedAffiliateSplit } from "@/lib/affiliate-split";
import { recordBuyerReferral } from "@/lib/referral-server";
import { ASTROCHIMPS_COLLECTION, mintPriceBaseAt } from "@/lib/chain/mint-config";

export const runtime = "nodejs";

const endpoint =
  PUBLIC_ENV.solanaRpc ||
  clusterApiUrl(
    (PUBLIC_ENV.solanaCluster === "mainnet-beta" ? "mainnet-beta" : "devnet") as "mainnet-beta" | "devnet",
  );
const conn = new Connection(endpoint, "confirmed");

/**
 * POST { wallet, signature } -> { ok, asset, signature, tier, name, imageUrl, milestone? }
 *
 * The main mint is already done by the time this is called - the buyer's
 * wallet signed and submitted the single combined transaction that
 * app/api/mint/prepare built (payment + NFT creation together, buyer pays
 * the real rent). This route only verifies that transaction actually landed
 * and matches what was staged in pending_chimp_mints, then records it and
 * settles any bonus draw it closes - it performs no minting of its own for
 * the primary tier.
 *
 * tx_signature keeps the exact same unique-constraint replay-guard role it
 * always had (see nft_mint_claims, migration 0010) - a duplicate confirm
 * call for an already-recorded signature returns the existing result
 * instead of erroring, rather than attempting (and failing) a second
 * milestone roll for the same mint.
 */
export async function POST(req: Request) {
  let body: { wallet?: unknown; signature?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const { wallet, signature } = body;
  if (typeof wallet !== "string" || typeof signature !== "string") {
    return NextResponse.json({ error: "missing fields" }, { status: 400 });
  }

  const db = supabaseAdmin();

  const { data: pending } = await db
    .from("pending_chimp_mints")
    .select("asset_address, tier, mint_number, name, image_url, uri, created_at")
    .eq("wallet", wallet)
    .maybeSingle();

  if (!pending) {
    // Either already confirmed (check nft_mint_claims for an idempotent
    // retry) or genuinely never prepared.
    const { data: already } = await db
      .from("nft_mint_claims")
      .select("asset_address, tier, mint_number")
      .eq("tx_signature", signature)
      .maybeSingle();
    if (already) {
      return NextResponse.json({
        ok: true,
        asset: already.asset_address,
        signature,
        tier: already.tier,
        name: `#${already.mint_number}`,
      });
    }
    return NextResponse.json(
      { error: "no pending mint found for this wallet - start a new mint" },
      { status: 404 },
    );
  }

  let tx;
  try {
    tx = await conn.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0 });
  } catch {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }
  if (!tx || tx.meta?.err) {
    return NextResponse.json({ error: "transaction not found or failed" }, { status: 422 });
  }

  // The buyer's browser holds every key that signed this transaction, so
  // nothing in it is trusted: re-verify the real payment and the staged
  // asset both appear in it, then (below) that the NFT is the staged one.
  // Paid in full to Astro Corp, or - only if prepare staged an affiliate
  // split for this exact NFT - 90% to Astro Corp and 10% to that affiliate.
  const requiredPrice = mintPriceBaseAt(pending.created_at);
  const split = await stagedAffiliateSplit(db, {
    assetAddress: pending.asset_address,
    buyer: wallet,
    kind: "chimp",
    signature,
  });
  let paidEnough = false;
  let affiliatePaid = false;
  try {
    ({ paid: paidEnough, affiliatePaid } = checkPayment(tx, wallet, requiredPrice, split));
  } catch {
    return NextResponse.json({ error: "bad wallet" }, { status: 400 });
  }
  const assetCreated = tx.transaction.message.accountKeys.some(
    (k) => k.pubkey.toBase58() === pending.asset_address,
  );
  if (!paidEnough || !assetCreated) {
    return NextResponse.json(
      { error: "transaction doesn't match the staged mint - try again" },
      { status: 422 },
    );
  }
  // The asset keypair is generated in the buyer's browser (see
  // app/api/mint/prepare), so check the NFT itself is the one we staged -
  // name, art (uri), owner, and the delegate as update authority.
  const mismatch = await verifyCreatedAsset(pending.asset_address, {
    owner: wallet,
    name: pending.name,
    uri: pending.uri ?? null,
    collection: ASTROCHIMPS_COLLECTION,
  });
  if (mismatch) {
    console.error("mint confirm: created NFT doesn't match the staged mint", { wallet, signature, mismatch });
    return NextResponse.json({ error: `NFT doesn't match the staged mint (${mismatch})` }, { status: 422 });
  }

  // A buyer who never signed in on the site still counts for whoever's
  // link brought them (lib/referral-server.ts). Before the claim, so the
  // sale is dated after the referral.
  await recordBuyerReferral(db, req, wallet, affiliatePaid ? (split?.wallet ?? null) : null);

  const { error: claimErr } = await db.from("nft_mint_claims").insert({
    tx_signature: signature,
    wallet,
    asset_address: pending.asset_address,
    tier: pending.tier,
    mint_number: pending.mint_number,
  });
  if (claimErr) {
    if (claimErr.code === "23505") {
      // Already recorded by an earlier confirm call for this exact
      // signature - return the same result instead of double-rolling the
      // milestone bonus below.
      return NextResponse.json({
        ok: true,
        asset: pending.asset_address,
        signature,
        tier: pending.tier,
        name: pending.name,
        imageUrl: pending.image_url,
      });
    }
    return NextResponse.json({ error: claimErr.message }, { status: 500 });
  }

  await db.from("pending_chimp_mints").delete().eq("wallet", wallet);
  if (affiliatePaid) await markAffiliatePaid(db, pending.asset_address, signature);

  // Every mint must land in the collection for the 3% resale royalty to
  // apply; failure never unwinds the mint (already final), it's surfaced
  // as a warning and logged for a manual fix (see /admin/status).
  const collectionJoined = await moveIntoCollection(pending.asset_address, ASTROCHIMPS_COLLECTION);

  const result: Record<string, unknown> = {
    ok: true,
    asset: pending.asset_address,
    signature,
    tier: pending.tier,
    name: pending.name,
    imageUrl: pending.image_url,
  };
  if (!collectionJoined) {
    // The NFT is real and the buyer's regardless - this only means it isn't
    // grouped under Astrochimps (and isn't covered by the 3% resale
    // royalty) until someone manually re-runs the collection-join step.
    result.warning =
      "Your Astrochimp is in your wallet. Adding it to the official collection didn't finish yet - Astro Corp will complete that, nothing more to pay.";
  }

  // The bonus One of One is drawn per block of mints, only once a block
  // fills (lib/chain/milestone.ts) - this mint may be the one that closes
  // one. Runs after the response so the buyer never waits on it.
  const mintNumber = pending.mint_number;
  after(() =>
    settleDraws(supabaseAdmin(), { mintNumber, signature }).catch((e) => console.error("bonus draw failed", e)),
  );

  return NextResponse.json(result);
}
