/**
 * Crews in Astroworld, and the player pass that tells the game server who
 * somebody is.
 *
 * The rules are the founders' answers of 2026-12-10: a crew is forged at a set
 * level by buying an NFT Banner (whoever holds the Banner leads), it holds up
 * to 250 members, and a big, proven crew can become a Dynasty.
 *
 * The pass: the game server has no accounts of its own. The site, which knows
 * who is signed in, hands the player a short-lived signed note ("this is
 * wallet X, handle Y, level N, in crew Z") and the game server checks the
 * signature. The site signs with a private key; the game server only holds
 * the public half, so a leak there cannot be used to forge passes or site
 * logins. Without a pass a player still gets in, as an unnamed visitor with no
 * crew - exactly as before passes existed.
 */

export const CREW_RULES = {
  /** Player level needed to forge a crew. */
  forgeLevel: 8,
  /** Price of the Banner, in US dollars, paid in $CHIMP. */
  bannerPriceUsd: 97,
  maxMembers: 250,
  /** The founders' example bar for a crew to become a Dynasty. */
  dynastyMinMembers: 100,
} as const;

export function canForgeCrew(level: number): boolean {
  return Number.isFinite(level) && level >= CREW_RULES.forgeLevel;
}

/** The short code shown in front of a member's name: 2-4 capital letters or digits. */
export const CREW_TAG_MIN = 2;
export const CREW_TAG_MAX = 4;

export function cleanCrewTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const tag = raw.trim().toUpperCase();
  return new RegExp(`^[A-Z0-9]{${CREW_TAG_MIN},${CREW_TAG_MAX}}$`).test(tag) ? tag : null;
}

/** "#rrggbb" only: it goes straight into styles on other players' screens. */
export function cleanCrewColor(raw: unknown): string | null {
  return typeof raw === "string" && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : null;
}

function cleanSlug(raw: unknown): string | null {
  return typeof raw === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(raw) ? raw : null;
}

/* ------------------------------ the player pass ------------------------------ */

export const PLAYER_PASS_AUDIENCE = "astroworld:pass";
/** Long enough to cover a slow first load, short enough that a copied pass is soon useless. */
export const PLAYER_PASS_TTL_S = 300;

export interface PassCrew {
  slug: string;
  tag: string;
  color: string;
}

export interface PlayerPass {
  wallet: string;
  handle: string;
  level: number;
  /** A wallet-free guest account: plays, but has no crew and earns none of its score. */
  guest: boolean;
  crew: PassCrew | null;
}

/** What the site puts in the signed pass (JWT claims). */
export interface PlayerPassClaims {
  aud: string;
  sub: string;
  exp: number;
  handle: string;
  lvl: number;
  guest?: boolean;
  crew?: PassCrew;
}

export function passClaims(pass: PlayerPass, nowS: number): PlayerPassClaims {
  return {
    aud: PLAYER_PASS_AUDIENCE,
    sub: pass.wallet,
    exp: nowS + PLAYER_PASS_TTL_S,
    handle: pass.handle,
    lvl: pass.level,
    ...(pass.guest ? { guest: true } : {}),
    ...(pass.crew && !pass.guest ? { crew: pass.crew } : {}),
  };
}

/**
 * Turn the claims of a pass whose signature has ALREADY been checked into a
 * pass, or null if it is expired, meant for something else, or malformed.
 * A crew with a bad tag or colour is dropped; the player still gets in.
 */
export function readPassClaims(claims: unknown, nowS: number): PlayerPass | null {
  if (!claims || typeof claims !== "object") return null;
  const c = claims as Record<string, unknown>;
  if (c.aud !== PLAYER_PASS_AUDIENCE) return null;
  if (typeof c.exp !== "number" || c.exp <= nowS) return null;
  if (typeof c.sub !== "string" || c.sub.length === 0 || c.sub.length > 64) return null;
  if (typeof c.handle !== "string" || !/^[A-Za-z0-9_-]{3,20}$/.test(c.handle)) return null;
  const level = typeof c.lvl === "number" && Number.isFinite(c.lvl) ? Math.max(1, Math.floor(c.lvl)) : 1;
  const guest = c.guest === true;

  let crew: PassCrew | null = null;
  if (!guest && c.crew && typeof c.crew === "object") {
    const raw = c.crew as Record<string, unknown>;
    const slug = cleanSlug(raw.slug);
    const tag = cleanCrewTag(raw.tag);
    const color = cleanCrewColor(raw.color);
    if (slug && tag && color) crew = { slug, tag, color };
  }
  return { wallet: c.sub, handle: c.handle, level, guest, crew };
}
