import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { utcDayOf } from "@/lib/analytics/days";
import { clientIp, dailySalt, isBot, isLocalHost, visitorHash } from "@/lib/analytics/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A brake for the whole site: past this many different visitors in one day
 * nothing more is stored, so a script sending made-up browser names cannot
 * fill the table.
 */
const DAILY_LIMIT = 200_000;

/** The visitor is never told anything went wrong: counting is not their problem. */
const answer = (kept: boolean) => NextResponse.json({ ok: true, kept }, { headers: { "Cache-Control": "no-store" } });

/**
 * POST -> { ok, kept }
 *
 * Counts one visitor for today (components/growth/visit-counter.tsx calls it
 * once per browser tab). No cookie is set or read and the IP address is not
 * stored: what is kept is the UTC day and a one-way code worked out from the
 * day, a salt that changes every day, the IP address and the browser's name
 * (lib/analytics/visitor.ts, table site_visits, migration 0050). A second
 * call from the same visitor on the same day changes nothing.
 */
export async function POST(req: Request) {
  try {
    const browser = req.headers.get("user-agent");
    if (isBot(browser)) return answer(false);
    // A copy of the site on a developer's own machine, or a preview of unreleased work, shares
    // the real table. The team trying things out there are not visitors.
    if (isLocalHost(req.headers.get("host")) || process.env.VERCEL_ENV === "preview") return answer(false);
    // The same server-only secret the session and the dev log's lock are built on. The salt is
    // derived from it, so it never needs storing and is different every day.
    const secret = process.env.JWT_SECRET;
    if (!secret) return answer(false);

    const day = utcDayOf(Date.now());
    const ip = clientIp(req.headers.get("x-forwarded-for"), req.headers.get("x-real-ip"));
    const visitor = visitorHash(day, dailySalt(secret, day), ip, (browser ?? "").slice(0, 400));

    const db = supabaseAdmin();
    const { count, error: countError } = await db.from("site_visits").select("day", { count: "exact", head: true }).eq("day", day);
    // No table (migration 0050 not run here): nowhere to count. A missing table answers a count with no number.
    if (countError || count === null || count >= DAILY_LIMIT) return answer(false);

    const { error } = await db.from("site_visits").upsert({ day, visitor_hash: visitor }, { onConflict: "day,visitor_hash", ignoreDuplicates: true });
    return answer(!error);
  } catch {
    return answer(false);
  }
}
