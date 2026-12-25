"use client";

import { useSyncExternalStore } from "react";
import { Buffer } from "buffer";
import type { Transaction } from "@solana/web3.js";
import { SOLANA_CLUSTER } from "@/lib/chain/connection";
import {
  connectPhantom,
  disconnectPhantom,
  getPhantom,
  onPhantomAccountChange,
  phantomAddress,
  withPhantomTimeout,
} from "@/lib/phantom";

/**
 * Every wallet a player can sign in with (devlog #36).
 *
 * Phantom keeps its direct, battle-tested path (lib/phantom.ts). Every other
 * wallet - Solflare, Jupiter, Backpack, MetaMask's Solana wallet, whatever is
 * installed - is found through the Wallet Standard, the same protocol the
 * wallet-adapter modal on Mint/Market uses. The protocol is two window
 * events, so it is spoken here directly instead of adding a dependency.
 */
export interface SiteWallet {
  id: string;
  name: string;
  /** data:image/... URI supplied by the wallet, or null. */
  icon: string | null;
  /** Prompts the wallet; resolves to the base58 address to sign in with. */
  connect(): Promise<string>;
  /** Addresses the wallet currently exposes to this page (may be empty). */
  addresses(): string[];
  signMessage(address: string, message: string): Promise<Uint8Array>;
  signTransaction(address: string, tx: Transaction): Promise<Transaction>;
  /** Fires when the wallet's accounts change. Returns an unsubscribe fn. */
  onChange(cb: () => void): () => void;
  disconnect(): Promise<void>;
}

// A Ledger waits for button presses on the device - give signing far longer
// than the 15 s "is the wallet stuck?" timeout used for connect.
const SIGN_TIMEOUT_MS = 120_000;
const CONNECT_TIMEOUT_MS = 60_000;
const STORAGE_KEY = "ac_signin_wallet";
const CHAIN = SOLANA_CLUSTER === "mainnet-beta" ? "solana:mainnet" : `solana:${SOLANA_CLUSTER}`;

/* ---------- Wallet Standard: the minimum of the spec we use ---------- */

interface StdAccount {
  address: string;
  chains: readonly string[];
}
interface StdWallet {
  name: string;
  icon?: string;
  chains: readonly string[];
  accounts: readonly StdAccount[];
  features: {
    "standard:connect"?: { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly StdAccount[] }> };
    "standard:disconnect"?: { disconnect(): Promise<void> };
    "standard:events"?: { on(event: "change", cb: (props: unknown) => void): () => void };
    "solana:signMessage"?: {
      signMessage(...inputs: { account: StdAccount; message: Uint8Array }[]): Promise<readonly { signature: Uint8Array }[]>;
    };
    "solana:signTransaction"?: {
      signTransaction(
        ...inputs: { account: StdAccount; transaction: Uint8Array; chain?: string }[]
      ): Promise<readonly { signedTransaction: Uint8Array }[]>;
    };
  };
}

const onSolana = (x: { chains: readonly string[] }) => x.chains?.some((c) => c.startsWith("solana:"));

function withTimeout<T>(promise: Promise<T>, wallet: string, label: string, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${wallet} didn't respond to "${label}". Unlock ${wallet}, then try again.`)),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function fromStandard(w: StdWallet): SiteWallet {
  const account = (address: string) => {
    const a = w.accounts.find((x) => x.address === address);
    if (!a) throw new Error(`${w.name} is no longer connected to that account. Connect again.`);
    return a;
  };
  return {
    id: `std:${w.name}`,
    name: w.name,
    icon: typeof w.icon === "string" && w.icon.startsWith("data:image/") ? w.icon : null,
    async connect() {
      const { accounts } = await withTimeout(w.features["standard:connect"]!.connect(), w.name, "connect", CONNECT_TIMEOUT_MS);
      const a = accounts.find(onSolana) ?? w.accounts.find(onSolana);
      if (!a) throw new Error(`${w.name} did not share a Solana account.`);
      return a.address;
    },
    addresses: () => w.accounts.filter(onSolana).map((a) => a.address),
    async signMessage(address, message) {
      const [out] = await withTimeout(
        w.features["solana:signMessage"]!.signMessage({ account: account(address), message: new TextEncoder().encode(message) }),
        w.name,
        "sign message",
        SIGN_TIMEOUT_MS,
      );
      return out.signature;
    },
    async signTransaction(address, tx) {
      const feature = w.features["solana:signTransaction"];
      if (!feature) throw new Error(`${w.name} can't sign in with a transaction.`);
      const [out] = await withTimeout(
        feature.signTransaction({
          account: account(address),
          transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
          chain: CHAIN,
        }),
        w.name,
        "sign in",
        SIGN_TIMEOUT_MS,
      );
      // Fetched here, not imported at the top: this file is behind the header's sign-in button,
      // so a top-level import sends the whole chain library to every visitor of every page.
      // By this point the caller has loaded it already, to build `tx`.
      const { Transaction } = await import("@solana/web3.js");
      return Transaction.from(Buffer.from(out.signedTransaction));
    },
    onChange: (cb) => w.features["standard:events"]?.on("change", cb) ?? (() => {}),
    async disconnect() {
      try {
        await w.features["standard:disconnect"]?.disconnect();
      } catch {
        /* already disconnected */
      }
    },
  };
}

const PHANTOM: SiteWallet = {
  id: "phantom",
  name: "Phantom",
  icon: null,
  connect: () => connectPhantom(),
  addresses: () => {
    const a = phantomAddress();
    return a ? [a] : [];
  },
  async signMessage(_address, message) {
    const p = getPhantom();
    if (!p) throw new Error("Phantom not detected");
    const { signature } = await withPhantomTimeout(
      p.signMessage(new TextEncoder().encode(message), "utf8"),
      "sign message",
      SIGN_TIMEOUT_MS,
    );
    return signature;
  },
  async signTransaction(_address, tx) {
    const p = getPhantom();
    if (!p) throw new Error("Phantom not detected");
    return withPhantomTimeout(p.signTransaction(tx), "sign in", SIGN_TIMEOUT_MS);
  },
  onChange: (cb) => onPhantomAccountChange(() => cb()),
  disconnect: () => disconnectPhantom(),
};

/* ---------- registry ---------- */

const NONE: SiteWallet[] = [];
const standard = new Map<StdWallet, SiteWallet>();
const listeners = new Set<() => void>();
let snapshot: SiteWallet[] = NONE;
let started = false;

/** Phantom, Solflare, Jupiter first; the rest by name. */
function rank(name: string): number {
  if (/^phantom/i.test(name)) return 0;
  if (/solflare/i.test(name)) return 1;
  if (/jupiter/i.test(name)) return 2;
  return 3;
}

function rebuild() {
  const direct = getPhantom() ? PHANTOM : null;
  const list: SiteWallet[] = direct ? [direct] : [];
  const seen = new Set(direct ? ["phantom"] : []);
  for (const [std, site] of standard) {
    const key = std.name.trim().toLowerCase();
    if (seen.has(key)) continue; // Phantom's own listing, or a wallet registered twice
    seen.add(key);
    list.push(site);
  }
  // The Phantom entry borrows the icon Phantom itself registers.
  if (direct) {
    for (const [std, site] of standard) if (std.name.trim().toLowerCase() === "phantom") PHANTOM.icon = site.icon;
  }
  list.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  snapshot = list.length ? list : NONE;
  for (const l of listeners) l();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  const api = Object.freeze({
    register(...wallets: StdWallet[]) {
      for (const w of wallets) {
        const usable =
          w && typeof w.name === "string" && onSolana(w) && w.features?.["standard:connect"] && w.features["solana:signMessage"];
        if (usable && !standard.has(w)) standard.set(w, fromStandard(w));
      }
      rebuild();
      return () => {
        for (const w of wallets) standard.delete(w);
        rebuild();
      };
    },
  });
  // Wallets that load after us announce themselves; wallets already loaded
  // answer the app-ready event.
  window.addEventListener("wallet-standard:register-wallet", (e) => {
    try {
      (e as CustomEvent<(a: typeof api) => void>).detail(api);
    } catch {
      /* a broken wallet must not break sign-in for the others */
    }
  });
  try {
    window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api }));
  } catch {
    /* same */
  }
  rebuild();
  // Phantom injects window.phantom a moment after some pages hydrate.
  window.addEventListener("load", rebuild, { once: true });
}

function subscribe(cb: () => void) {
  start();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Wallets detected on this page. Empty on the server and until hydration. */
export function useSiteWallets(): SiteWallet[] {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => NONE,
  );
}

/* ---------- which wallet the player signed in with ---------- */

export function rememberSignInWallet(id: string) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* private window */
  }
}

/** Id of the wallet used for the current session. Phantom for older sessions. */
export function signInWalletId(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "phantom";
  } catch {
    return "phantom";
  }
}

/** Log-out helper: disconnect the wallet the player signed in with. */
export async function disconnectSignInWallet(): Promise<void> {
  start();
  const id = signInWalletId();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private window */
  }
  const wallet = snapshot.find((w) => w.id === id);
  if (wallet) await wallet.disconnect();
  else if (id === "phantom") await disconnectPhantom();
}

/* ---------- phones without a wallet in the browser ---------- */

export function isMobileBrowser(): boolean {
  return typeof navigator !== "undefined" && /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
}

/** Reopen the current page inside Solflare's in-app browser. */
export function openInSolflareBrowser(): void {
  const target = encodeURIComponent(window.location.href);
  const ref = encodeURIComponent(window.location.origin);
  window.location.href = `https://solflare.com/ul/v1/browse/${target}?ref=${ref}`;
}

export const SOLFLARE_INSTALL_URL = "https://solflare.com/download";
