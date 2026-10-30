import type { ResourceKind } from "@/lib/game/mining";

export type MissionType = "reaction" | "trivia" | "astro-run" | "dodge" | "mining";
export type { ResourceKind };

export interface Property {
  id: string;
  name: string;
  zone: string;
  type: string;
  priceChimp: number;
  ownerWallet: string | null;
  acquiredAt: string | null;
  blurb: string | null;
  /** 'held' = Astro Corp inventory, not released for sale (independent of ownerWallet). */
  status: "listed" | "held";
  /** Resolved server-side; null if no real photo exists yet for this type. */
  image: string | null;
  /** Set by the owner via POST /api/market/list; null if not listed for resale. */
  resalePrice: number | null;
  resaleListedAt: string | null;
  /**
   * Set once this property has gone through the new NFT mint flow
   * (app/api/land/claim). Legacy properties (the 5 remaining owned ones from
   * the old off-chain system) have this null - only those get the old
   * list/delist resale controls; a real NFT trades on-chain instead.
   */
  assetAddress: string | null;
}

/**
 * A property in the new NFT-based land system (see app/api/land,
 * app/api/land/claim) - distinct from the legacy off-chain Property above.
 * Ownership lives on-chain once assetAddress is set; nothing here tracks
 * resale, since that happens through wallet/marketplace transfer, not a
 * DB-mediated listing.
 */
export interface LandProperty {
  id: string;
  name: string;
  zone: string;
  type: string;
  priceChimp: number;
  blurb: string | null;
  imageUrl: string | null;
  assetAddress: string | null;
  nonTransferable: boolean;
}

/** A property as it physically stands in the 3D world (GET /api/world/properties). */
export interface WorldProperty {
  id: string;
  name: string;
  zone: string;
  type: string;
  priceChimp: number;
  /** "for_sale": live on the market. "sold": an owned NFT. "coming_soon":
   *  placed in the world, but its art/metadata isn't uploaded yet. */
  status: "for_sale" | "sold" | "coming_soon";
  /** Handle from the owner_wallet cache - can lag behind an external
   *  (e.g. Tensor) resale, since the on-chain asset is the real owner. */
  ownerHandle: string | null;
  plotX: number;
  plotZ: number;
  plotRotation: number;
}

export interface Crew {
  id: string;
  slug: string;
  name: string;
  emoji: string;
  color: string; // hex, used for accents
  blurb: string;
}

export interface MissionDef {
  slug: string;
  title: string;
  type: MissionType;
  blurb: string;
  baseXp: number;
  href: string;
  /** Shown on the dashboard but not playable yet (card + page say "coming soon"). */
  comingSoon?: boolean;
}

export interface PlayerProfile {
  wallet: string;
  handle: string;
  crewSlug: string | null;
  xp: number;
  gold: number;
  resources: Record<ResourceKind, number>;
  miningTool: number;
  createdAt: string;
  lastRenamedAt: string | null;
}

export interface MeResponse {
  player: PlayerProfile | null;
  crew: Crew | null;
  today: {
    date: string; // UTC YYYY-MM-DD
    missions: Array<{
      def: MissionDef;
      completed: boolean;
      bestScore: number | null;
      xpEarned: number;
      higherIsBetter: boolean;
    }>;
    xpEarnedToday: number;
  };
  /** Pre-launch $CHIMP projection (read-only; no token on chain yet). */
  week: {
    start: string; // Monday 00:00 UTC, YYYY-MM-DD
    xp: number; // your XP earned this week
    poolXp: number; // total XP earned this week across all players
    projectedChimp: number; // your projected share of the weekly pool
  };
  /** Frozen, unclaimed weekly allocations. Base units are strings (bigint). */
  rewards: {
    claimableBaseUnits: string;
    weeks: Array<{ weekStart: string; chimpBaseUnits: string }>;
  };
  streak: {
    count: number; // current consecutive-day streak
    best: number; // longest streak ever
    playedToday: boolean; // a mission completed this UTC day
    atRisk: boolean; // count > 0 and not played today
    nextMilestone: number | null; // next milestone day, or null past the top
  };
  /** Rank ladder (lib/game/ranks.ts) - computed from level + properties owned. */
  rank: {
    name: string;
    index: number;
    unlocks: string;
    next: { name: string; minLevel: number; minProperties: number } | null;
    level: number;
    propertiesOwned: number;
  };
  /** Handle-change rules (see PATCH /api/me) - server-computed so the client never redoes the date math. */
  rename: {
    /** ISO timestamp - renames are free up to this instant. */
    freeUntil: string;
    /** ISO timestamp, or null if not on cooldown right now. */
    nextAvailableAt: string | null;
    /** Whole $CHIMP required for a rename once past freeUntil. */
    priceChimp: number;
  };
}

export interface LeaderboardPlayer {
  rank: number;
  wallet: string;
  handle: string;
  crewSlug: string | null;
  xp: number;
  streak: number;
}

export interface LeaderboardCrew {
  rank: number;
  slug: string;
  name: string;
  emoji: string;
  color: string;
  totalXp: number;
  members: number;
}

export interface LeaderboardResponse {
  players: LeaderboardPlayer[];
  crews: LeaderboardCrew[];
  updatedAt: string;
}

/** Payload embedded in a signed mission "start" token. */
export interface StartTokenClaims {
  wallet: string;
  slug: string;
  /** mission start time, unix seconds (distinct from the JWT's own `iat`) */
  sat: number;
  /** mission-specific server-side secret data (e.g. trivia answer key) */
  data?: Record<string, unknown>;
}

export interface SubmitResult {
  ok: true;
  xpAwarded: number;
  totalXp: number;
  alreadyClaimedToday: boolean;
  scoreAccepted: number;
  /** Present when this run advanced the daily streak. */
  streak?: {
    count: number;
    bonusXp: number; // streak % bonus on this run
    milestoneXp: number; // flat milestone bonus, 0 if none
  };
  goldAwarded: number;
  totalGold?: number;
  /** Present only for the mining mission - ore is paid per-permit, not
   *  gated by alreadyClaimedToday like XP/Gold-from-XP are. */
  mining?: {
    depth: number;
    zone: string;
    permitId: string;
    found: Record<"gold" | ResourceKind, number>;
    totals: Record<"gold" | ResourceKind, number>;
  };
}

/** GET /api/mining - the session wallet's mining status. */
export interface MiningStatus {
  realWallet: boolean;
  toolTier: number;
  permitPriceChimp: number;
  permits: {
    unstarted: number;
    resumable: boolean;
    startedToday: number;
    dailyCap: number;
  };
}
