/**
 * $CHIMP supply and the locked allocations, as read from the Solana chain.
 * One list feeds the whitepaper and the blog so the two can never disagree.
 *
 * Everything here was read from the accounts themselves on SUPPLY_CHECKED
 * (the mint account, and each Streamflow contract account), not copied from
 * an announcement. The founders announced the contracts on X on Dec 11,
 * 2026 (ANNOUNCEMENT_URL). To re-check: the mint's supply and authorities
 * with getParsedAccountInfo; a contract's deposit, dates and "cancelable"
 * switches from its account; a price-accelerated contract's ceiling and
 * full-speed weekly amount from the account named as its sender.
 *
 * Only contracts that are open today are listed. A contract that has been
 * cancelled and closed is history, not an allocation.
 */
import { CHIMP_MINT } from "@/lib/chain/mint-config";

export const SUPPLY_CHECKED = "December 31, 2026";

/** Whole $CHIMP in existence. The mint authority is revoked, so this can only ever go down (burns). */
export const CHIMP_SUPPLY = 399_999_717;

export const ANNOUNCEMENT_URL = "https://x.com/Astrochimpz/status/2131384146903642582";
export const LIQUIDITY_LOCK_URL = "https://x.com/Astrochimpz/status/2121126329558929521";
export const VESTING_DASHBOARD_URL = `https://app.streamflow.finance/token-dashboard/solana/mainnet/${CHIMP_MINT}`;

/** The ceiling written into the price-accelerated contracts, in US dollars. A contract setting, never a forecast. */
export const PRICE_CEILING_USD = 0.1;

export interface VestingContract {
  /** Who the tokens unlock to. */
  holder: string;
  role: string;
  /** Whole $CHIMP placed in the contract. */
  amount: number;
  /** "linear": the same amount every month. "price": weekly, faster as the market price rises. */
  kind: "linear" | "price";
  started: string;
  /** The latest the last token can unlock. */
  lastUnlock: string;
  /** Price-accelerated contracts only: total years at the ceiling price or above. */
  fastestYears?: number;
  /** Whether the project can cancel the contract and take back what has not unlocked. */
  cancellable: boolean;
  /** The Streamflow contract account. */
  contract: string;
}

export const VESTING: VestingContract[] = [
  {
    holder: "Astro Corp",
    role: "Project funding: development and operations",
    amount: 100_000_000,
    kind: "linear",
    started: "Nov 21, 2026",
    lastUnlock: "Nov 18, 2036",
    cancellable: false,
    contract: "9yTZkyN2KDBykYhUWhxBnqiMsCEQoGWKejW5RHaJBhxi",
  },
  {
    holder: "Chalk",
    role: "Founder",
    amount: 60_000_000,
    kind: "price",
    started: "Nov 21, 2026",
    lastUnlock: "Nov 15, 2036",
    fastestYears: 7,
    cancellable: false,
    contract: "Ehfj5jKvAvLrQ6K5AfFksxQaQ4v9deNm4J5qhVisL8bD",
  },
  {
    holder: "David",
    role: "Co-Founder",
    amount: 10_000_000,
    kind: "price",
    started: "Dec 11, 2026",
    lastUnlock: "Dec 5, 2036",
    fastestYears: 3,
    cancellable: true,
    contract: "6KBAKUgeEj5SBwYewgd17Ya7ED2GUoFEVbBbxtoTd8ws",
  },
  {
    holder: "Zee",
    role: "Founding dev team",
    amount: 10_000_000,
    kind: "price",
    started: "Dec 11, 2026",
    lastUnlock: "Dec 5, 2036",
    fastestYears: 3,
    cancellable: true,
    contract: "2Wuc4M8svytR6uXHnzuECeyc2csq5bX3JZGHYjh21Rhk",
  },
  {
    holder: "Omah",
    role: "Founding dev team",
    amount: 10_000_000,
    kind: "price",
    started: "Dec 11, 2026",
    lastUnlock: "Dec 5, 2036",
    fastestYears: 3,
    cancellable: true,
    contract: "7DyuHjALyZ7GprvreaTujpmwiEqWBLfGvnxY6AhTB2JX",
  },
];

/** The people, in the order the founders announced them. Each one's allocation is their contract above. */
export const TEAM: { name: string; role: string }[] = VESTING.filter((v) => v.kind === "price").map((v) => ({
  name: v.holder,
  role: v.role,
}));

export const VESTING_TOTAL = VESTING.reduce((sum, v) => sum + v.amount, 0);

export const contractUrl = (contract: string) =>
  `https://app.streamflow.finance/contract/solana/mainnet/${contract}`;

/** "25.0%": a share of everything in existence, to one decimal. */
export const shareOfSupply = (amount: number) => `${((amount / CHIMP_SUPPLY) * 100).toFixed(1)}%`;

/** "100M", "10M": the round figures these allocations are. */
export const millions = (amount: number) => `${(amount / 1_000_000).toLocaleString("en-US")}M`;

/** One sentence on how a contract lets go of its tokens. */
export function unlockLine(v: VestingContract): string {
  if (v.kind === "linear") return "The same amount every month for 10 years.";
  return `Weekly. 10 years at the slowest, ${v.fastestYears} at the fastest.`;
}
