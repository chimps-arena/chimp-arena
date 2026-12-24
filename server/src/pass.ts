/**
 * Checks a player pass (see shared/src/crews.ts): a compact JWT signed by the
 * site with Ed25519. This server holds only the public key
 * (ASTROWORLD_PASS_PUBLIC_KEY, base64 of the SPKI DER), so nothing here can
 * sign a pass.
 *
 * No key configured, or a pass that fails any check: null. The room then lets
 * the player in as an unnamed visitor, so a broken or expired pass never locks
 * anyone out of the world.
 */
import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { readPassClaims, type PlayerPass } from "@chimp-arena/shared";

let cached: KeyObject | null | undefined;

function publicKey(): KeyObject | null {
  if (cached !== undefined) return cached;
  const b64 = process.env.ASTROWORLD_PASS_PUBLIC_KEY?.trim();
  if (!b64) return (cached = null);
  try {
    cached = createPublicKey({ key: Buffer.from(b64, "base64"), format: "der", type: "spki" });
    if (cached.asymmetricKeyType !== "ed25519") throw new Error(`expected an ed25519 key, got ${cached.asymmetricKeyType}`);
  } catch (err) {
    console.error("ASTROWORLD_PASS_PUBLIC_KEY is not usable; players will join without passes.", err);
    cached = null;
  }
  return cached;
}

/** Tests: use this key (or none) instead of the environment's. */
export function setPassPublicKey(key: KeyObject | null | undefined): void {
  cached = key;
}

/** Whether this server can check passes at all (reported by /health). */
export function passesEnabled(): boolean {
  return publicKey() !== null;
}

const MAX_PASS_LENGTH = 2048;

export function verifyPass(token: unknown, nowMs = Date.now()): PlayerPass | null {
  const key = publicKey();
  if (!key || typeof token !== "string" || token.length > MAX_PASS_LENGTH) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  try {
    const header = JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as { alg?: unknown };
    // Only the one algorithm: never let the token choose how it is checked.
    if (header.alg !== "EdDSA") return null;
    if (!verify(null, Buffer.from(`${head}.${body}`), key, Buffer.from(sig, "base64url"))) return null;
    return readPassClaims(JSON.parse(Buffer.from(body, "base64url").toString("utf8")), Math.floor(nowMs / 1000));
  } catch {
    return null;
  }
}
