/**
 * Tells the site how a match ended, so each signed-in fighter's Glory is kept
 * with their account (shared/src/glory.ts has the rules; the site applies them).
 *
 * Signed with a secret both sides hold (ASTROWORLD_REPORT_SECRET), because the
 * site must know a report came from this server and not from someone's
 * browser. Where to send it: ASTROWORLD_SITE_URL (e.g. https://example.com).
 *
 * Either one missing: nothing is sent, and the game tells players their
 * result is kept on their own device only. A failed send is retried a few
 * times and then dropped: a match never waits on the site.
 */
import { createHmac } from "node:crypto";
import { REPORT_SIGNATURE_HEADER, reportSigningText, type ArenaMatchReport } from "@chimp-arena/shared";

const REPORT_PATH = "/api/astroworld/matches";
const RETRY_AFTER_MS = [2_000, 10_000, 30_000];
const TIMEOUT_MS = 8_000;

interface Target {
  url: string;
  secret: string;
}

let override: Target | null | undefined;

function target(): Target | null {
  if (override !== undefined) return override;
  const site = process.env.ASTROWORLD_SITE_URL?.trim().replace(/\/+$/, "");
  const secret = process.env.ASTROWORLD_REPORT_SECRET?.trim();
  if (!site || !secret) return null;
  return { url: `${site}${REPORT_PATH}`, secret };
}

/** Tests: send to this address with this secret (or nowhere), instead of the environment's. */
export function setReportTarget(t: Target | null | undefined): void {
  override = t;
}

/** Whether finished matches are reported at all (shown by /health). */
export function reportingEnabled(): boolean {
  return target() !== null;
}

export function signReport(body: string, secret: string, now: number): string {
  return `t=${now},v1=${createHmac("sha256", secret).update(reportSigningText(now, body)).digest("hex")}`;
}

async function send(to: Target, body: string): Promise<boolean> {
  try {
    const res = await fetch(to.url, {
      method: "POST",
      headers: { "content-type": "application/json", [REPORT_SIGNATURE_HEADER]: signReport(body, to.secret, Date.now()) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // 4xx: the site read it and said no. Sending the same thing again won't change that.
    if (res.status >= 400 && res.status < 500) {
      console.error(`match report refused by the site (${res.status})`);
      return true;
    }
    return res.ok;
  } catch {
    return false;
  }
}

/** Send a finished match to the site. Never throws, never blocks the room. */
export function reportMatch(report: ArenaMatchReport): void {
  const to = target();
  if (!to || report.results.length === 0) return;
  const body = JSON.stringify(report);
  void (async () => {
    for (let attempt = 0; ; attempt++) {
      if (await send(to, body)) return;
      const wait = RETRY_AFTER_MS[attempt];
      if (wait === undefined) {
        console.error(`match report ${report.matchId} could not be delivered; dropped`);
        return;
      }
      await new Promise((r) => setTimeout(r, wait));
    }
  })();
}
