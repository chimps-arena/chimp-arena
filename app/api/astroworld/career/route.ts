import { NextResponse } from "next/server";
import type { Career } from "@chimp-arena/shared";
import { getSession } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/server";
import { loadCareer, reportSecret } from "@/lib/astroworld/glory-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export interface CareerResponse {
  /** The signed-in player's Arena career, or null: not signed in, or Glory is not kept on this deployment. */
  career: Career | null;
  /** A guest account: its career is kept, but only wallet players are on the leaderboard. */
  guest: boolean;
}

/**
 * GET -> CareerResponse
 *
 * Null means the game keeps the career on the player's own device instead.
 */
export async function GET() {
  const none: CareerResponse = { career: null, guest: false };
  const session = await getSession();
  // No secret: no match report can reach this site, so there is nothing to keep a career from.
  if (!session || !reportSecret()) return NextResponse.json(none, NO_STORE);
  const career = await loadCareer(supabaseAdmin(), session.wallet, Date.now());
  return NextResponse.json({ career, guest: session.wallet.startsWith("guest_") } satisfies CareerResponse, NO_STORE);
}
