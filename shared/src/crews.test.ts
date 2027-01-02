import { describe, expect, it } from "vitest";
import { canForgeCrew, cleanCrewColor, cleanCrewTag, passClaims, PLAYER_PASS_TTL_S, readPassClaims, type PlayerPass } from "./crews";

const NOW = 1_800_000_000;
const pass: PlayerPass = {
  wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  handle: "Caesar_01",
  level: 9,
  guest: false,
  crew: { slug: "thunder-apes", tag: "TA", color: "#ef4444" },
};

describe("crew rules", () => {
  it("lets a crew be forged from level 8", () => {
    expect(canForgeCrew(7)).toBe(false);
    expect(canForgeCrew(8)).toBe(true);
    expect(canForgeCrew(Number.NaN)).toBe(false);
  });

  it("accepts tags of 2-4 capitals or digits and nothing else", () => {
    expect(cleanCrewTag(" ta ")).toBe("TA");
    expect(cleanCrewTag("AP3S")).toBe("AP3S");
    expect(cleanCrewTag("A")).toBeNull();
    expect(cleanCrewTag("APES5")).toBeNull();
    expect(cleanCrewTag("<b>")).toBeNull();
    expect(cleanCrewTag(42)).toBeNull();
  });

  it("accepts only plain hex colours", () => {
    expect(cleanCrewColor("#EF4444")).toBe("#ef4444");
    expect(cleanCrewColor("red")).toBeNull();
    expect(cleanCrewColor("#fff;background:url(x)")).toBeNull();
  });
});

describe("player pass", () => {
  it("survives the round trip", () => {
    expect(readPassClaims(passClaims(pass, NOW), NOW + 10)).toEqual(pass);
  });

  it("expires", () => {
    const claims = passClaims(pass, NOW);
    expect(readPassClaims(claims, NOW + PLAYER_PASS_TTL_S - 1)).not.toBeNull();
    expect(readPassClaims(claims, NOW + PLAYER_PASS_TTL_S)).toBeNull();
  });

  it("refuses a token made for something else", () => {
    expect(readPassClaims({ ...passClaims(pass, NOW), aud: "chimp-arena:session" }, NOW)).toBeNull();
  });

  it("refuses a handle that could not have come from the site", () => {
    expect(readPassClaims({ ...passClaims(pass, NOW), handle: "<img src=x>" }, NOW)).toBeNull();
    expect(readPassClaims({ ...passClaims(pass, NOW), handle: "ab" }, NOW)).toBeNull();
  });

  it("gives a guest no crew, whatever the claims say", () => {
    const guest = readPassClaims({ ...passClaims(pass, NOW), guest: true }, NOW);
    expect(guest?.guest).toBe(true);
    expect(guest?.crew).toBeNull();
    expect(passClaims({ ...pass, guest: true }, NOW).crew).toBeUndefined();
  });

  it("drops a crew with a bad tag or colour but keeps the player", () => {
    const bad = readPassClaims({ ...passClaims(pass, NOW), crew: { slug: "thunder-apes", tag: "TOOLONG", color: "#ef4444" } }, NOW);
    expect(bad?.handle).toBe("Caesar_01");
    expect(bad?.crew).toBeNull();
  });

  it("treats a missing or odd level as level 1", () => {
    expect(readPassClaims({ ...passClaims(pass, NOW), lvl: "99" }, NOW)?.level).toBe(1);
    expect(readPassClaims({ ...passClaims(pass, NOW), lvl: -3 }, NOW)?.level).toBe(1);
  });
});

describe("the weekly crew race", () => {
  it("starts its week on Monday 00:00 UTC", async () => {
    const { crewWeekStart, crewWeekEndsAt, shiftCrewWeek } = await import("./crews");
    expect(crewWeekStart(Date.parse("2026-12-25T17:00:00Z"))).toBe("2026-12-21"); // a Friday
    expect(crewWeekStart(Date.parse("2026-12-21T00:00:00Z"))).toBe("2026-12-21"); // the first second of Monday
    expect(crewWeekStart(Date.parse("2026-12-27T23:59:59Z"))).toBe("2026-12-21"); // the last second of Sunday
    expect(crewWeekStart(Date.parse("2026-12-28T00:00:00Z"))).toBe("2026-12-28");
    expect(shiftCrewWeek("2026-12-28", -1)).toBe("2026-12-21");
    expect(shiftCrewWeek("2026-12-28", 1)).toBe("2027-01-04"); // across the new year
    expect(new Date(crewWeekEndsAt("2026-12-21")).toISOString()).toBe("2026-12-28T00:00:00.000Z");
  });

  it("adds up every member who scored and lists crews that did not", async () => {
    const { tallyCrewWeek } = await import("./crews");
    const week = tallyCrewWeek(
      ["apes", "bloc", "idle"],
      [
        { crew: "apes", score: 300 },
        { crew: "apes", score: 50.9 },
        { crew: "bloc", score: 400 },
        { crew: "bloc", score: 0 }, // turned up, scored nothing
        { crew: "gone", score: 999 }, // a crew that is not in the race
      ],
    );
    expect(week).toEqual([
      { slug: "bloc", score: 400, active: 1 },
      { slug: "apes", score: 350, active: 2 },
      { slug: "idle", score: 0, active: 0 },
    ]);
  });

  it("counts each member's Glory up to the daily cap, one day at a time", async () => {
    const { crewGloryByMember, CREW_GLORY_DAILY_CAP } = await import("./crews");
    expect(CREW_GLORY_DAILY_CAP).toBe(500);
    const glory = crewGloryByMember([
      { wallet: "grinder", day: "2026-12-26", glory: 440 },
      { wallet: "grinder", day: "2026-12-26", glory: 430 }, // the day is full from here on
      { wallet: "grinder", day: "2026-12-26", glory: 370 },
      { wallet: "grinder", day: "2026-12-27", glory: 210 }, // a new day counts again
      { wallet: "casual", day: "2026-12-26", glory: 150 },
      { wallet: "casual", day: "2026-12-26", glory: 0 }, // a match without a kill
      { wallet: "idle", day: "2026-12-26", glory: 0 },
    ]);
    expect(glory.get("grinder")).toBe(500 + 210);
    expect(glory.get("casual")).toBe(150);
    expect(glory.has("idle")).toBe(false);
    // With no cap everything counts.
    expect(crewGloryByMember([{ wallet: "a", day: "2026-12-26", glory: 900 }], Infinity).get("a")).toBe(900);
  });

  it("breaks a level score by turnout, and names no winner of an empty week", async () => {
    const { crewWeekWinner, rankCrewWeek } = await import("./crews");
    const level = [
      { slug: "apes", score: 500, active: 2 },
      { slug: "bloc", score: 500, active: 5 },
    ];
    expect(rankCrewWeek(level)[0].slug).toBe("bloc");
    expect(crewWeekWinner(level)?.slug).toBe("bloc");
    expect(crewWeekWinner([{ slug: "apes", score: 0, active: 0 }])).toBeNull();
    expect(crewWeekWinner([])).toBeNull();
  });
});
