import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/server";
import { affiliateSummary } from "@/lib/affiliate-server";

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
    return NextResponse.json(await affiliateSummary(supabaseAdmin(), session.wallet));
  } catch (e) {
    console.error("affiliate summary failed", e);
    return NextResponse.json({ error: "couldn't load affiliate progress" }, { status: 500 });
  }
}
