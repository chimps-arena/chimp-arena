/**
 * What the founders read on /devlog/feedback: what players wrote from the
 * Feedback button inside Astroworld (app/api/astroworld/feedback), and the
 * game's own reports of visits that went wrong (app/api/astroworld/trace,
 * every row whose message starts "[auto]"). Both are kept in beta_feedback
 * (migration 0049). Server-only: the table cannot be read from a browser.
 */
import { supabaseAdmin } from "@/lib/supabase/server";

export type FeedbackContext = Record<string, string | number | boolean>;

export interface FeedbackRow {
  id: number;
  at: string;
  /** Written by the game itself, not by a person. */
  auto: boolean;
  message: string;
  handle: string | null;
  contact: string | null;
  context: FeedbackContext;
}

const AUTO = "[auto]";

/** The newest rows, people's and the game's own together. Null when the table could not be read. */
export async function betaFeedback(limit = 400): Promise<FeedbackRow[] | null> {
  const { data, error } = await supabaseAdmin()
    .from("beta_feedback")
    .select("id, created_at, handle, message, contact, context")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return null;
  return (data ?? []).map((r) => {
    const message = String(r.message ?? "");
    const auto = message.startsWith(AUTO);
    return {
      id: r.id as number,
      at: r.created_at as string,
      auto,
      message: auto ? message.slice(AUTO.length).trim() : message,
      handle: (r.handle as string | null) ?? null,
      contact: (r.contact as string | null) ?? null,
      context: (r.context && typeof r.context === "object" ? r.context : {}) as FeedbackContext,
    };
  });
}

/** How many rows of each kind came in over the last `hours`. Null when the table could not be read. */
export async function feedbackLately(hours = 24): Promise<{ people: number; auto: number } | null> {
  const db = supabaseAdmin();
  const iso = new Date(Date.now() - hours * 3_600_000).toISOString();
  const count = (auto: boolean) => {
    const q = db.from("beta_feedback").select("id", { count: "exact", head: true }).gte("created_at", iso);
    return auto ? q.like("message", `${AUTO}%`) : q.not("message", "like", `${AUTO}%`);
  };
  const [people, auto] = await Promise.all([count(false), count(true)]);
  // A count on a missing table can come back with no number and no error.
  if (people.error || auto.error || people.count === null || auto.count === null) return null;
  return { people: people.count, auto: auto.count };
}

/** "Chrome on Android" from a browser's own description of itself. */
export function browserLabel(ua: string): string {
  const os = /iPhone|iPod/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux"
                : "";
  // Wallet apps open the game in their own browser and say so; the rest are ordered so that a
  // browser built on another (Edge on Chrome, Chrome on Safari's engine) is named, not its base.
  const app = /Phantom/i.test(ua)
    ? "Phantom"
    : /Solflare/i.test(ua)
      ? "Solflare"
      : /EdgA?\/|EdgiOS/.test(ua)
        ? "Edge"
        : /OPR\/|OPT\//.test(ua)
          ? "Opera"
          : /SamsungBrowser/.test(ua)
            ? "Samsung Internet"
            : /FxiOS|Firefox\//.test(ua)
              ? "Firefox"
              : /CriOS|Chrome\//.test(ua)
                ? "Chrome"
                : /Safari\//.test(ua)
                  ? "Safari"
                  : "";
  return [app, os].filter(Boolean).join(" on ") || "Unknown browser";
}

/** Phone, tablet or computer, from what the game noted about the device. */
export function deviceKind(c: FeedbackContext): "Phone" | "Tablet" | "Computer" | null {
  const ua = typeof c.browser === "string" ? c.browser : "";
  if (/iPad/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "Tablet";
  if (/iPhone|iPod|Android/.test(ua)) return "Phone";
  if (typeof c.touch === "boolean") return c.touch ? "Phone" : "Computer";
  return ua ? "Computer" : null;
}
