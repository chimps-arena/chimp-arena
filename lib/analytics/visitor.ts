/**
 * How the site tells one day's visitors apart without cookies and without
 * keeping anyone's IP address (app/api/visit, migration 0050).
 *
 * A visitor is stored as a one-way code worked out from the UTC day, a salt
 * that is different every day, the IP address and the browser's description
 * of itself. The IP address cannot be read back out of the code, and the same
 * person gets a different code the next day, so nobody can be followed from
 * one day to the next. Nothing here touches the database or the request, so it
 * is covered by a unit test (lib/analytics/analytics.test.ts).
 */
import { createHash, createHmac } from "node:crypto";

/** The day's salt, worked out from a secret only the server holds. A new day gives a new salt. */
export function dailySalt(secret: string, day: string): string {
  return createHmac("sha256", secret).update(`site-visits:${day}`).digest("hex");
}

/** The code one visitor gets for one day: 64 hex characters. */
export function visitorHash(day: string, salt: string, ip: string, userAgent: string): string {
  // Line breaks cannot appear in a request header, so the four parts can never run into each other.
  return createHash("sha256").update(`${day}\n${salt}\n${ip}\n${userAgent}`).digest("hex");
}

/** Search engines, link previews, uptime checks and scripts: anything that says it is not a person's browser. */
const BOT = /bot|crawl|spider|slurp|preview|scan|monitor|uptime|pingdom|headless|lighthouse|pagespeed|facebookexternalhit|embedly|whatsapp|curl|wget|python|node-fetch|undici|axios|go-http|okhttp|java\/|postman|insomnia|vercel/i;

/** Is this request from an obvious bot? A request that does not name its browser counts as one. */
export function isBot(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? "").trim();
  return ua.length < 8 || BOT.test(ua);
}

/** The visitor's address as the host reports it: the first entry of x-forwarded-for, else x-real-ip. */
export function clientIp(forwardedFor: string | null | undefined, realIp: string | null | undefined): string {
  return (forwardedFor ?? "").split(",")[0].trim() || (realIp ?? "").trim();
}

/** The site as a developer runs it: localhost or a loopback address, with or without a port. */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function isLocalHost(host: string | null | undefined): boolean {
  return LOCAL_HOST.test((host ?? "").trim());
}
