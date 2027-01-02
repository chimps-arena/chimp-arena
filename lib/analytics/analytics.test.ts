/**
 * The pure parts of the analytics page and the visitor count.
 * Run from the repo root: npx vitest run lib/analytics
 */
import { describe, expect, it } from "vitest";
import { dayOfIso, daysBefore, lastDays, sumByDay, sumRecent, utcDayOf } from "./days";
import { clientIp, dailySalt, isBot, isLocalHost, visitorHash } from "./visitor";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

describe("days", () => {
  it("names the UTC day of a moment, whatever the clock says locally", () => {
    expect(utcDayOf(Date.UTC(2026, 11, 26, 0, 0, 0))).toBe("2026-12-26");
    expect(utcDayOf(Date.UTC(2026, 11, 26, 23, 59, 59))).toBe("2026-12-26");
    expect(utcDayOf(Date.UTC(2026, 11, 27, 0, 0, 0))).toBe("2026-12-27");
  });

  it("reads the day out of what the database returns", () => {
    expect(dayOfIso("2026-12-26")).toBe("2026-12-26");
    expect(dayOfIso("2026-12-26T23:30:00+00:00")).toBe("2026-12-26");
    // 23:30 in a zone two hours behind UTC is already the next UTC day.
    expect(dayOfIso("2026-12-26T23:30:00-02:00")).toBe("2026-12-27");
    expect(dayOfIso(null)).toBeNull();
    expect(dayOfIso("not a date")).toBeNull();
  });

  it("steps back over month and year ends", () => {
    expect(daysBefore("2026-12-26", 0)).toBe("2026-12-26");
    expect(daysBefore("2027-01-01", 1)).toBe("2026-12-31");
    expect(daysBefore("2028-03-01", 1)).toBe("2028-02-29");
    expect(daysBefore("2026-12-21", -6)).toBe("2026-12-27");
  });

  it("lists the last days newest first", () => {
    expect(lastDays("2027-01-02", 4)).toEqual(["2027-01-02", "2027-01-01", "2026-12-31", "2026-12-30"]);
  });

  it("adds up today, the last 7 days and the last 30 days, today included", () => {
    const today = "2026-12-26";
    const rows = [
      { day: "2026-12-26", n: 2 }, // today
      { day: "2026-12-20", n: 3 }, // the 7th day back: still in the week
      { day: "2026-12-19", n: 5 }, // the 8th: only in the month
      { day: "2026-11-27", n: 7 }, // the 30th: still in the month
      { day: "2026-11-26", n: 11 }, // the 31st: out
      { day: "2026-12-27", n: 13 }, // tomorrow: out
      { day: null, n: 17 }, // unreadable: out
    ];
    expect(sumRecent(rows, today, (r) => r.day, (r) => r.n)).toEqual({ today: 2, week: 5, month: 17 });
    // Without an amount every row counts as one.
    expect(sumRecent(rows, today, (r) => r.day)).toEqual({ today: 1, week: 2, month: 4 });
  });

  it("adds rows up day by day, in the order the days are given", () => {
    const days = lastDays("2026-12-26", 3);
    const rows = ["2026-12-26", "2026-12-24", "2026-12-24", "2026-12-23", null];
    expect(sumByDay(rows, days, (d) => d)).toEqual([1, 0, 2]);
    expect(sumByDay(rows, days, (d) => d, () => 10)).toEqual([10, 0, 20]);
  });
});

describe("visitor code", () => {
  const secret = "a-test-secret-not-a-real-one";
  const day = "2026-12-26";

  it("gives the same visitor the same code all day", () => {
    const salt = dailySalt(secret, day);
    expect(visitorHash(day, salt, "203.0.113.7", CHROME)).toBe(visitorHash(day, salt, "203.0.113.7", CHROME));
    expect(visitorHash(day, salt, "203.0.113.7", CHROME)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives a different code for another address or another browser", () => {
    const salt = dailySalt(secret, day);
    const code = visitorHash(day, salt, "203.0.113.7", CHROME);
    expect(visitorHash(day, salt, "203.0.113.8", CHROME)).not.toBe(code);
    expect(visitorHash(day, salt, "203.0.113.7", IPHONE)).not.toBe(code);
  });

  it("gives the same visitor a different code the next day", () => {
    const next = "2026-12-27";
    expect(dailySalt(secret, next)).not.toBe(dailySalt(secret, day));
    expect(visitorHash(next, dailySalt(secret, next), "203.0.113.7", CHROME)).not.toBe(visitorHash(day, dailySalt(secret, day), "203.0.113.7", CHROME));
  });

  it("depends on the server's secret, and never contains the address", () => {
    expect(dailySalt("another-secret", day)).not.toBe(dailySalt(secret, day));
    expect(dailySalt(secret, day)).not.toContain(secret);
    expect(visitorHash(day, dailySalt(secret, day), "203.0.113.7", CHROME)).not.toContain("203.0.113.7");
  });

  it("keeps the parts apart, so two different visitors cannot be glued into one code", () => {
    const salt = dailySalt(secret, day);
    expect(visitorHash(day, salt, "10.0.0.1", "1Browser")).not.toBe(visitorHash(day, salt, "10.0.0.11", "Browser"));
  });
});

describe("who is counted", () => {
  it("counts people's browsers", () => {
    expect(isBot(CHROME)).toBe(false);
    expect(isBot(IPHONE)).toBe(false);
  });

  it("leaves out bots, previews, scripts and requests that do not name a browser", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Twitterbot/1.0",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
      "curl/8.5.0",
      "python-requests/2.32.3",
      "node",
      "",
      null,
      undefined,
    ]) {
      expect(isBot(ua)).toBe(true);
    }
  });

  it("takes the visitor's address from the first forwarded entry", () => {
    expect(clientIp("203.0.113.7, 10.0.0.1", "10.0.0.2")).toBe("203.0.113.7");
    expect(clientIp(" 203.0.113.7 ", null)).toBe("203.0.113.7");
    expect(clientIp(null, "198.51.100.4")).toBe("198.51.100.4");
    expect(clientIp(null, null)).toBe("");
  });

  it("knows a developer's own machine from the real site", () => {
    for (const host of ["localhost", "localhost:3222", "127.0.0.1:3000", "[::1]:3000", "LOCALHOST:3000"]) expect(isLocalHost(host)).toBe(true);
    for (const host of ["astrochimpz.com", "www.astrochimpz.com", "localhost.example.com", "", null, undefined]) expect(isLocalHost(host)).toBe(false);
  });
});
