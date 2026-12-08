import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { affiliateSummary } from "@/lib/affiliate-server";
import { chainEndpoint } from "@/lib/chain/connection";
import { CHIMP_MINT } from "@/lib/chain/mint-config";

/**
 * Can this wallet be paid inside a purchase? Only if it already has a
 * $CHIMP token account (lib/affiliate-split.ts). null = couldn't check, so
 * the panel says nothing rather than something wrong.
 */
async function walletReady(wallet: string): Promise<boolean | null> {
  try {
    const ata = getAssociatedTokenAddressSync(new PublicKey(CHIMP_MINT), new PublicKey(wallet));
    return (await new Connection(chainEndpoint(), "confirmed").getAccountInfo(ata)) !== null;
  } catch {
    return null;
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET -> AffiliateSummary for the signed-in wallet (Safu Bank's affiliate
 * panel, devlog #21). Read-only; see lib/affiliate-server.ts.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (session.wallet.startsWith("guest_")) {
    return NextResponse.json({ error: "connect a wallet to be an affiliate" }, { status: 403 });
  }
  try {
    const [summary, ready] = await Promise.all([
      affiliateSummary(supabaseAdmin(), session.wallet),
      walletReady(session.wallet),
    ]);
    return NextResponse.json({ ...summary, walletReady: ready });
  } catch (e) {
    console.error("affiliate summary failed", e);
    return NextResponse.json({ error: "couldn't load affiliate progress" }, { status: 500 });
  }
}
