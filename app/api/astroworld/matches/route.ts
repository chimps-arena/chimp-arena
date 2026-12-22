import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ARENA_MATCH, readMatchReport, REPORT_MAX_AGE_MS, REPORT_SIGNATURE_HEADER, reportSigningText } from "@chimp-arena/shared";
import { supabaseAdmin } from "@/lib/supabase/server";
import { recordMatch, reportSecret } from "@/lib/astroworld/glory-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_CHARS = 16_000;
/** The kill that ends a match can land in the same instant as another fighter's. */
const LIMITS = { minFighters: ARENA_MATCH.minFighters, maxFighters: ARENA_MATCH.maxFighters, maxKills: ARENA_MATCH.killTarget + 10 };

/** Check "t=<ms>,v1=<hex>" against the body. Constant-time, and only fresh signatures pass. */
function signedByGameServer(header: string | null, body: string, secret: string, now: number): boolean {
  const m = /^t=(\d{10,16}),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  const t = Number(m[1]);
  if (!Number.isFinite(t) || Math.abs(now - t) > REPORT_MAX_AGE_MS) return false;
  const want = createHmac("sha256", secret).update(reportSigningText(t, body)).digest();
  const got = Buffer.from(m[2], "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * POST (game server only) -> { ok, saved, duplicate }
 *
 * How an Arena match ended, for the fighters who have an account. Signed with
 * the secret this site and the game server share (ASTROWORLD_REPORT_SECRET),
 * so a browser cannot report a match. The Glory each result is worth is worked
 * out here, never taken from the report.
 */
export async function POST(req: Request) {
  const secret = reportSecret();
  if (!secret) return NextResponse.json({ error: "match reports are not set up" }, { status: 503 });

  const body = await req.text();
  const now = Date.now();
  if (body.length > MAX_BODY_CHARS || !signedByGameServer(req.headers.get(REPORT_SIGNATURE_HEADER), body, secret, now)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const report = readMatchReport(raw, LIMITS);
  // The match must have just ended: the day it counts for is taken from its own time.
  if (!report || Math.abs(now - report.at) > REPORT_MAX_AGE_MS * 2) return NextResponse.json({ error: "bad report" }, { status: 400 });
  if (report.results.length === 0) return NextResponse.json({ ok: true, saved: 0, duplicate: 0 });

  const db = supabaseAdmin();
  // Only accounts that exist (a pass can outlive a deleted account).
  const { data: known, error } = await db
    .from("players")
    .select("wallet")
    .in(
      "wallet",
      report.results.map((r) => r.wallet),
    );
  if (error) return NextResponse.json({ error: "db error" }, { status: 500 });
  const exists = new Set((known ?? []).map((p) => p.wallet as string));

  let saved = 0;
  let duplicate = 0;
  for (const { wallet, ...line } of report.results) {
    if (!exists.has(wallet)) continue;
    const outcome = await recordMatch(db, wallet, report.matchId, report.at, report.fighters, line);
    // 500 so the game server tries again: nothing is stored twice (one row per player per match).
    if (outcome === "unavailable") return NextResponse.json({ error: "could not store the match" }, { status: 500 });
    if (outcome === "saved") saved++;
    else duplicate++;
  }
  return NextResponse.json({ ok: true, saved, duplicate });
}
