// Makes the key pair for Astroworld player passes (see shared/src/crews.ts).
//
//   node scripts/astroworld-pass-keys.mjs
//
// Prints two lines. The PRIVATE one goes to the site only (Vercel env, or
// .env.local); the PUBLIC one goes to the game server only (fly secrets, or
// server/.env). Both halves must come from the same run. To replace a leaked
// private key, run this again and set both: passes last five minutes, so
// nobody is logged out.
import { generateKeyPairSync } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
console.log(`ASTROWORLD_PASS_PRIVATE_KEY=${privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")}`);
console.log(`ASTROWORLD_PASS_PUBLIC_KEY=${publicKey.export({ format: "der", type: "spki" }).toString("base64")}`);
