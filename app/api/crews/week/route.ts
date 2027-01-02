import { NextResponse } from "next/server";
import type { CrewWeekResponse } from "@chimp-arena/shared";
import { supabaseAdmin } from "@/lib/supabase/server";
import { readCrewWeek } from "@/lib/crews/week";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One database read serves everyone for this long. */
const FRESH_MS = 60_000;
/** A failed read is tried again sooner than a good one is refreshed. */
const RETRY_MS = 10_000;

let cached: { at: number; body: CrewWeekResponse } | null = null;

/**
 * GET -> this week's crew race (every crew, leader first) and last week's
 * winner, whose banners fly in the Arena. Public: it holds crew totals only,
 * no player.
 */
export async function GET() {
  const now = Date.now();
  if (!cached || now - cached.at > (cached.body.ready ? FRESH_MS : RETRY_MS)) {
    cached = { at: now, body: await readCrewWeek(supabaseAdmin(), now) };
  }
  return NextResponse.json(cached.body, { headers: { "Cache-Control": "no-store" } });
}
