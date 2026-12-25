/**
 * Which animation clip in an artist's .glb plays which move.
 *
 * Artists (and Mixamo) name clips all sorts of ways - "Idle", "Rifle Aiming
 * Idle", "mixamo.com|Walking" - so clips are matched by keyword, not exact
 * name. Used by the game (to pick the clip) and by scripts/check-models.mjs
 * (to tell the artist what's missing), so both always agree.
 *
 * Self-contained on purpose (no imports): the check script loads this file
 * directly with Node's built-in TypeScript support.
 */

export type ClipRole =
  | "idle"
  | "walk"
  | "run"
  | "crouch"
  | "jump"
  | "rifleIdle"
  | "rifleWalk"
  | "rifleRun"
  | "rifleBack"
  | "reload"
  | "fire"
  | "death"
  | "deathFront"
  | "drive";

/** Checked in order: the first matching rule wins, so specific ones come first. */
const RULES: [ClipRole, RegExp][] = [
  ["deathFront", /(death|dying).*(forward|front)/i],
  ["death", /death|dying|die\b/i],
  ["drive", /driv|sitting|seated/i],
  ["reload", /reload/i],
  ["fire", /fire|shoot/i],
  ["rifleBack", /(rifle|aim|gun).*back|back.*(rifle|aim|gun)/i],
  ["rifleRun", /(rifle|aim|gun).*(run|sprint|charge)|(run|sprint|charge).*(rifle|aim|gun)/i],
  ["rifleWalk", /(rifle|aim|gun).*(walk|jog|strafe)|(walk|jog|strafe).*(rifle|aim|gun)/i],
  ["rifleIdle", /rifle|aim|gun/i],
  ["crouch", /crouch/i],
  ["jump", /jump/i],
  ["run", /run|sprint/i],
  ["walk", /walk/i],
  ["idle", /idle|breath|stand/i],
];

export function clipRole(name: string): ClipRole | null {
  for (const [role, re] of RULES) if (re.test(name)) return role;
  return null;
}

/** A model must have these to be usable at all. */
export const REQUIRED_ROLES: ClipRole[] = ["idle", "walk"];
/** Nice to have - the game falls back to the nearest move without them. */
export const OPTIONAL_ROLES: ClipRole[] = ["run", "crouch", "jump", "rifleIdle", "rifleWalk", "rifleRun", "rifleBack", "reload", "death", "deathFront", "drive"];

/** When a role's clip is missing, play this one instead. */
export const FALLBACK: Record<ClipRole, ClipRole | null> = {
  idle: null,
  walk: "idle",
  run: "walk",
  crouch: "walk",
  jump: "idle",
  rifleIdle: "idle",
  rifleWalk: "walk",
  rifleRun: "run",
  rifleBack: "rifleWalk",
  reload: "rifleIdle",
  fire: "rifleIdle",
  death: "idle",
  deathFront: "death",
  drive: "idle",
};

/** Map a model's clip names to roles (first clip found per role wins). */
export function mapClips(names: string[]): Partial<Record<ClipRole, string>> {
  const out: Partial<Record<ClipRole, string>> = {};
  for (const n of names) {
    const role = clipRole(n);
    if (role && !out[role]) out[role] = n;
  }
  return out;
}

/** Follow the fallback chain until a move the model actually has: that move, or null. */
export function resolveAs(role: ClipRole, have: Partial<Record<ClipRole, string>>): ClipRole | null {
  let r: ClipRole | null = role;
  while (r) {
    if (have[r]) return r;
    r = FALLBACK[r];
  }
  return null;
}

/** Follow the fallback chain until a role the model actually has. */
export function resolveRole(role: ClipRole, have: Partial<Record<ClipRole, string>>): string | null {
  const as = resolveAs(role, have);
  return as ? have[as]! : null;
}
