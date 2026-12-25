import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, ColyseusTestServer } from "@colyseus/testing";
import { passClaims, PLAYER_PASS_TTL_S, type HubChatBroadcast, type PlayerPass } from "@chimp-arena/shared";
import appConfig from "./app.config";
import { setPassPublicKey, verifyPass } from "./pass";
import { HubRoomState } from "./rooms/HubRoom";
import { ArenaRoom } from "./rooms/ArenaRoom";

type State = InstanceType<typeof HubRoomState>;

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

/** What the site does (lib/astroworld/pass.ts), with plain node crypto. */
function signPass(claims: unknown, key: KeyObject, header: unknown = { alg: "EdDSA" }): string {
  const data = `${b64(header)}.${b64(claims)}`;
  return `${data}.${sign(null, Buffer.from(data), key).toString("base64url")}`;
}

const site = generateKeyPairSync("ed25519");
const stranger = generateKeyPairSync("ed25519");
const NOW_MS = 1_800_000_000_000;
const NOW_S = NOW_MS / 1000;

const caesar: PlayerPass = {
  wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
  handle: "Caesar_01",
  level: 9,
  guest: false,
  crew: { slug: "thunder-apes", tag: "TA", color: "#ef4444" },
};

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`waitFor() timed out after ${timeoutMs}ms`);
}

describe("player pass", () => {
  beforeAll(() => setPassPublicKey(site.publicKey));
  afterAll(() => setPassPublicKey(undefined));

  it("accepts a pass the site signed", () => {
    expect(verifyPass(signPass(passClaims(caesar, NOW_S), site.privateKey), NOW_MS)).toEqual(caesar);
  });

  it("refuses a pass signed by anyone else", () => {
    expect(verifyPass(signPass(passClaims(caesar, NOW_S), stranger.privateKey), NOW_MS)).toBeNull();
  });

  it("refuses a pass edited after signing", () => {
    const [head, , sig] = signPass(passClaims(caesar, NOW_S), site.privateKey).split(".");
    const edited = b64({ ...passClaims(caesar, NOW_S), handle: "Somebody_Else" });
    expect(verifyPass(`${head}.${edited}.${sig}`, NOW_MS)).toBeNull();
  });

  it("refuses a token that picks its own algorithm", () => {
    const claims = passClaims(caesar, NOW_S);
    expect(verifyPass(`${b64({ alg: "none" })}.${b64(claims)}.`, NOW_MS)).toBeNull();
    expect(verifyPass(signPass(claims, site.privateKey, { alg: "HS256" }), NOW_MS)).toBeNull();
  });

  it("refuses an expired pass and plain rubbish", () => {
    const token = signPass(passClaims(caesar, NOW_S), site.privateKey);
    expect(verifyPass(token, NOW_MS + PLAYER_PASS_TTL_S * 1000)).toBeNull();
    for (const junk of [undefined, null, 7, "", "a.b", "a.b.c", "x".repeat(5000)]) expect(verifyPass(junk, NOW_MS)).toBeNull();
  });

  it("checks nothing when the server has no key: everyone is a visitor", () => {
    setPassPublicKey(null);
    expect(verifyPass(signPass(passClaims(caesar, NOW_S), site.privateKey), NOW_MS)).toBeNull();
    setPassPublicKey(site.publicKey);
  });
});

describe("passes in the rooms", () => {
  let colyseus: ColyseusTestServer;
  const fresh = (pass: PlayerPass, key: KeyObject = site.privateKey) => signPass(passClaims(pass, Math.floor(Date.now() / 1000)), key);

  beforeAll(async () => {
    setPassPublicKey(site.publicKey);
    colyseus = await boot(appConfig);
  });
  afterAll(async () => {
    await colyseus.shutdown();
    setPassPublicKey(undefined);
  });

  it("a signed-in player wears their site handle and crew; others see it", async () => {
    const room = await colyseus.createRoom("hub");
    // The typed name is ignored when there is a pass.
    const a = await colyseus.connectTo(room, { name: "NotCaesar", pass: fresh(caesar) });
    const b = await colyseus.connectTo(room, { name: "Zee" });
    await waitFor(() => !!b.state.players.get(a.sessionId));
    const seen = b.state.players.get(a.sessionId)!;
    expect(seen.name).toBe("Caesar_01");
    expect(seen.crew).toBe("thunder-apes");
    expect(seen.crewTag).toBe("TA");
    expect(seen.crewColor).toBe("#ef4444");

    const lines: HubChatBroadcast[] = [];
    b.onMessage("chat", (line: HubChatBroadcast) => lines.push(line));
    a.send("chat", { text: "hail" });
    await waitFor(() => lines.length > 0);
    expect(lines[0].crewTag).toBe("TA");
  });

  it("a forged pass gets in as a visitor with no crew", async () => {
    const room = await colyseus.createRoom("hub");
    const a = await colyseus.connectTo(room, { name: "Zee", pass: fresh(caesar, stranger.privateKey) });
    const p = colyseus.getRoomById<State>(room.roomId).state.players.get(a.sessionId)!;
    expect(p.name).toBe("Zee");
    expect(p.crewTag).toBe("");
  });

  it("an Arena spectator keeps their crew when a fighter's place comes free", async () => {
    const real = { ...ArenaRoom.timings };
    // A short match: a freed place is handed over when the room is waiting or a match has ended,
    // so the spectator is seated within a second or two whatever phase the leave lands in.
    ArenaRoom.timings = { countdownMs: 300, liveMs: 600, resultsMs: 300, respawnMs: 300, loadShieldMs: 0 };
    try {
      const room = await colyseus.createRoom("arena");
      const server = colyseus.getRoomById<State>(room.roomId);
      const fighters = [];
      for (let i = 0; i < 8; i++) fighters.push(await colyseus.connectTo(room, { name: `F${i}` }));
      const late = await colyseus.connectTo(room, { pass: fresh(caesar) });
      expect(server.state.players.get(late.sessionId)).toBeUndefined();
      await fighters[0].leave();
      await waitFor(() => !!server.state.players.get(late.sessionId), 4000);
      const p = server.state.players.get(late.sessionId)!;
      expect(p.name).toBe("Caesar_01");
      expect(p.crewTag).toBe("TA");
    } finally {
      ArenaRoom.timings = real;
    }
  });
});
