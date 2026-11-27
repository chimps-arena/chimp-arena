import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/server";
import { utcDay } from "@/lib/game/config";

export const runtime = "nodejs";

/**
 * POST { p: "/path" } -> 204. One page view, for the team stats page
 * (devlog #20). No cookies: the visitor id is a one-way hash of a server
 * secret, today's date, the IP and the browser string, so it can't be
 * reversed or linked across days. Bots and previews are skipped.
 */
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|vercel/i;
const SKIP = /^\/(devlog|admin|api)(\/|$)/;

export async function POST(req: Request) {
  const done = new Response(null, { status: 204 });
  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT.test(ua)) return done;

  let path: unknown;
  try {
    path = (JSON.parse(await req.text()) as { p?: unknown }).p;
  } catch {
    return done;
  }
  if (typeof path !== "string" || !path.startsWith("/") || SKIP.test(path)) return done;
  // Group share links and other per-item pages so the list stays readable.
  const clean = path
    .split(/[?#]/)[0]
    .replace(/^\/p\/[^/]+/, "/p/*")
    .slice(0, 200);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const day = utcDay();
  const visitor = createHash("sha256")
    .update(`${process.env.JWT_SECRET ?? ""}|${day}|${ip}|${ua}`)
    .digest("hex")
    .slice(0, 32);

  try {
    await supabaseAdmin().rpc("record_visit", { p_day: day, p_visitor: visitor, p_path: clean });
  } catch {
    // counting is best-effort
  }
  return done;
}
