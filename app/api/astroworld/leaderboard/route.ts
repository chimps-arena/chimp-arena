import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { topFighters, type ArenaLeader } from "@/lib/astroworld/glory-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOP_N = 50;
/** One database read serves everyone for this long. */
const FRESH_MS = 20_000;

export interface ArenaLeaderboardResponse {
  /** Null: Glory is not being kept on this deployment yet. */
  fighters: ArenaLeader[] | null;
  updatedAt: string;
}

let cached: { at: number; body: ArenaLeaderboardResponse } | null = null;

/** GET -> the Arena's top fighters by Glory. Wallet players only. */
export async function GET() {
  const now = Date.now();
  if (!cached || now - cached.at > FRESH_MS) {
    const fighters = await topFighters(supabaseAdmin(), TOP_N);
    cached = { at: now, body: { fighters, updatedAt: new Date(now).toISOString() } };
  }
  return NextResponse.json(cached.body, { headers: { "Cache-Control": "no-store" } });
}
