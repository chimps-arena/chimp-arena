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
