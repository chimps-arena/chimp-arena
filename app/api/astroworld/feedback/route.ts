import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { supabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MESSAGE = { min: 3, max: 2000 };
const CONTACT_MAX = 120;
/**
 * A brake for the whole site, so a script cannot fill the table. Per-visitor
 * limits belong in the Vercel firewall, as with guest sign-ups.
 */
const BURST_LIMIT = 60;
const BURST_WINDOW_MS = 10 * 60_000;

const WHERE = new Set(["door", "arena", "world"]);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Only the few facts the game sends, each checked: nothing else from the browser is stored. */
function readContext(raw: unknown, userAgent: string | null): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  const c = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (typeof c.where === "string" && WHERE.has(c.where)) out.where = c.where;
  if (typeof c.touch === "boolean") out.touch = c.touch;
  if (c.quality === "high" || c.quality === "low") out.quality = c.quality;
  if (typeof c.screen === "string" && /^\d{2,5}x\d{2,5}$/.test(c.screen)) out.screen = c.screen;
  if (typeof c.online === "boolean") out.online = c.online;
  if (userAgent) out.browser = userAgent.slice(0, 200);
  return out;
}

/**
 * POST { message, contact?, context? } -> { ok }
 *
 * Feedback from inside the game. Anyone can send it, signed in or not.
 */
export async function POST(req: Request) {
  let body: { message?: unknown; contact?: unknown; context?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  // "[auto]" marks the game's own reports; a person's message never starts with it.
  const message = text(body.message, MESSAGE.max)?.replace(/^(\[auto\]\s*)+/i, "") ?? null;
  if (!message || message.length < MESSAGE.min) return NextResponse.json({ error: "Write a few words first." }, { status: 400 });

  const db = supabaseAdmin();
  const since = new Date(Date.now() - BURST_WINDOW_MS).toISOString();
  // The game's own automatic reports (app/api/astroworld/trace) share the table and are counted there, not here.
  const { count, error: countError } = await db.from("beta_feedback").select("id", { count: "exact", head: true }).gte("created_at", since).not("message", "like", "[auto]%");
  // The table is not there: this deployment has not had migration 0049. (A count that fails comes back
  // with no number, and not always with an error.)
  if (countError || count === null) return NextResponse.json({ error: "Feedback is not switched on here yet." }, { status: 503 });
  if ((count ?? 0) >= BURST_LIMIT) return NextResponse.json({ error: "A lot of feedback is coming in. Try again in a few minutes." }, { status: 429 });

  const session = await getSession();
  let handle: string | null = null;
  if (session) {
    const { data } = await db.from("players").select("handle").eq("wallet", session.wallet).maybeSingle();
    handle = (data?.handle as string | undefined) ?? null;
  }
  const { error } = await db.from("beta_feedback").insert({
    // A session can outlive its account; only a wallet that still exists is linked.
    wallet: handle ? session!.wallet : null,
    handle,
    message,
    contact: text(body.contact, CONTACT_MAX),
    context: readContext(body.context, req.headers.get("user-agent")),
  });
  if (error) return NextResponse.json({ error: "Could not save that. Try again in a minute." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
