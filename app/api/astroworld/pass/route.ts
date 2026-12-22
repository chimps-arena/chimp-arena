import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/server";
import { crewBySlug } from "@/lib/game/config";
import { levelFromXp } from "@/lib/game/xp";
import { signPlayerPass } from "@/lib/astroworld/pass";

export const runtime = "nodejs";

const NONE = { headers: { "Cache-Control": "no-store" } };

/**
 * GET -> { pass: string | null }
 *
 * The signed note the game server uses to know who is joining: handle, level
 * and crew, good for a few minutes (see shared/src/crews.ts). Not signed in,
 * or passes not set up on this deployment: null, and the game lets the
 * player in as a visitor.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ pass: null }, NONE);

  const { data: row, error } = await supabaseAdmin()
    .from("players")
    .select("handle, crew_slug, xp")
    .eq("wallet", session.wallet)
    .maybeSingle();
  if (error || !row?.handle) return NextResponse.json({ pass: null }, NONE);

  const guest = session.wallet.startsWith("guest_");
  const crew = crewBySlug(row.crew_slug);
  const pass = await signPlayerPass({
    wallet: session.wallet,
    handle: row.handle,
    level: levelFromXp(row.xp ?? 0),
    guest,
    crew: crew && !guest ? { slug: crew.slug, tag: crew.tag, color: crew.color } : null,
  });
  return NextResponse.json({ pass }, NONE);
}
