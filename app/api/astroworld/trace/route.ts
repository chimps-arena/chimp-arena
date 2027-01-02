import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A brake for the whole site, counted apart from what players write
 * themselves (app/api/astroworld/feedback), so a burst of automatic reports
 * can never crowd out a person's message, or the other way round.
 */
const BURST_LIMIT = 120;
const BURST_WINDOW_MS = 10 * 60_000;
/** Every automatic row starts with this; the feedback route leaves them out of its own count. */
const AUTO = "[auto]";

const STAGE: Record<string, string> = {
  open: "while the page was opening",
  door: "on the start screen",
  fight: "while loading a match",
  explore: "while loading the open world",
  joined: "in the first seconds of play",
  playing: "while playing",
};
const KINDS = new Set(["closed", "error", "graphics-lost"]);
/** The site as a developer runs it: localhost or a loopback address, with or without a port. */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const num = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v * 100) / 100) : null);
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * POST { kind, stage, lived, inStage, models, safe, tier, detail?, hidden?, gfx?, device } -> { ok }
 *
 * The game's own account of a visit that went wrong (components/astroworld/load-report.ts):
 * the page was closed under the player, a script failed, or the graphics were taken away.
 * No account, no wallet, nothing the player typed: the stage it happened at and the kind
 * of device. Kept with the feedback, where the founders already look.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const kind = typeof body.kind === "string" && KINDS.has(body.kind) ? body.kind : null;
  const stage = typeof body.stage === "string" && body.stage in STAGE ? body.stage : null;
  if (!kind || !stage) return NextResponse.json({ error: "invalid report" }, { status: 400 });
  // A copy of the site running on a developer's own machine shares the real table. Its reports
  // (test runs, half-built code) are not players' and would bury theirs on /devlog/feedback.
  if (LOCAL_HOST.test(req.headers.get("host") ?? "")) return NextResponse.json({ ok: true, kept: false });

  const db = supabaseAdmin();
  const since = new Date(Date.now() - BURST_WINDOW_MS).toISOString();
  const { count, error: countError } = await db.from("beta_feedback").select("id", { count: "exact", head: true }).gte("created_at", since).like("message", `${AUTO}%`);
  // No table (migration 0049 not run here): nothing to keep the report in. Not the visitor's problem.
  if (countError || count === null) return NextResponse.json({ ok: false }, { status: 503 });
  if (count >= BURST_LIMIT) return NextResponse.json({ ok: false }, { status: 429 });

  const lived = num(body.lived, 86_400);
  const models = num(body.models, 10_000);
  const detail = str(body.detail, 300);
  const d = body.device && typeof body.device === "object" ? (body.device as Record<string, unknown>) : {};
  const context: Record<string, string | number | boolean> = { kind, stage };
  const put = (key: string, value: string | number | boolean | null) => {
    if (value !== null) context[key] = value;
  };
  put("lived", lived);
  put("inStage", num(body.inStage, 86_400));
  put("models", models);
  if (typeof body.safe === "boolean") context.safe = body.safe;
  if (body.tier === "high" || body.tier === "low") context.quality = body.tier;
  put("detail", detail);
  // Whether the player was looking at the page when it happened (a phone takes the graphics from a tab in the background).
  if (typeof body.hidden === "boolean") context.hidden = body.hidden;
  // What the game had asked the graphics card to hold, as the 3D library counts it.
  const g = body.gfx && typeof body.gfx === "object" ? (body.gfx as Record<string, unknown>) : {};
  put("geometries", num(g.geo, 1_000_000));
  put("textures", num(g.tex, 1_000_000));
  put("shaders", num(g.prog, 100_000));
  // With the glow on (High graphics) a frame ends in a full-screen pass, and the counter has only
  // seen that one call: the scene's own count is not in it, so it is left out.
  const calls = num(g.calls, 1_000_000);
  if (calls !== null && calls > 2) {
    put("drawCalls", calls);
    put("triangles", num(g.tris, 1_000_000_000));
  }
  put("scriptMB", num(g.heapMB, 1_000_000));
  if (typeof d.screen === "string" && /^\d{2,5}x\d{2,5}$/.test(d.screen)) context.screen = d.screen;
  put("dpr", num(d.dpr, 10));
  put("memoryGB", num(d.memory, 1024));
  put("cores", num(d.cores, 1024));
  if (typeof d.touch === "boolean") context.touch = d.touch;
  put("net", str(d.net, 12));
  put("gpu", str(d.gpu, 120));
  put("browser", str(req.headers.get("user-agent"), 200));

  const when = `${STAGE[stage]}${lived !== null ? `, ${lived} s after opening` : ""}${models ? ` (${models} models loaded)` : ""}`;
  const message =
    kind === "closed"
      ? `${AUTO} The game closed by itself ${when}.`
      : kind === "graphics-lost"
        ? `${AUTO} The graphics stopped ${when}${context.hidden === true ? ", with the page in the background" : ""}.`
        : `${AUTO} Script error ${when}: ${detail ?? "no detail"}`;

  const { error } = await db.from("beta_feedback").insert({ wallet: null, handle: null, message: message.slice(0, 2000), contact: null, context });
  if (error) return NextResponse.json({ ok: false }, { status: 500 });
  return NextResponse.json({ ok: true });
}
