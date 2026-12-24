/**
 * Signs the player pass the game server checks (see shared/src/crews.ts).
 *
 * The key is Ed25519. This site holds the private half
 * (ASTROWORLD_PASS_PRIVATE_KEY, base64 of the PKCS8 DER); the game server
 * holds only the public half. Make a pair with
 * `node scripts/astroworld-pass-keys.mjs`.
 *
 * No key set (a preview build, a fresh checkout): no pass. The game still
 * works, with everyone a visitor.
 */
import { importPKCS8, SignJWT } from "jose";
import { passClaims, type PlayerPass } from "@chimp-arena/shared";

type SigningKey = Awaited<ReturnType<typeof importPKCS8>>;
let cached: Promise<SigningKey | null> | undefined;

function signingKey(): Promise<SigningKey | null> {
  cached ??= (async () => {
    const b64 = process.env.ASTROWORLD_PASS_PRIVATE_KEY?.trim();
    if (!b64) return null;
    try {
      return await importPKCS8(`-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`, "EdDSA");
    } catch (err) {
      console.error("ASTROWORLD_PASS_PRIVATE_KEY is not usable; no player passes will be issued.", err);
      return null;
    }
  })();
  return cached;
}

export async function signPlayerPass(pass: PlayerPass): Promise<string | null> {
  const key = await signingKey();
  if (!key) return null;
  const claims = passClaims(pass, Math.floor(Date.now() / 1000));
  return new SignJWT({ ...claims }).setProtectedHeader({ alg: "EdDSA" }).sign(key);
}
