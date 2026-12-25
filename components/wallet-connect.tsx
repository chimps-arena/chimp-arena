"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import bs58 from "bs58";
import { Buffer } from "buffer";
import { useSession } from "@/components/session-provider";
import { PHANTOM_INSTALL_URL } from "@/lib/phantom";
import { openInPhantomBrowser } from "@/lib/phantom-deeplink";
import {
  isMobileBrowser,
  openInSolflareBrowser,
  rememberSignInWallet,
  SOLFLARE_INSTALL_URL,
  useSiteWallets,
  type SiteWallet,
} from "@/lib/wallets";

type Status = "idle" | "connecting" | "signing" | "verifying" | "error";
type Method = "message" | "tx";

const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const isRejection = (msg: string) => /reject|denied|cancel|user rejected/i.test(msg);

/**
 * Connect a wallet and run the sign-in-with-signature challenge against
 * /api/auth/*. The session is a 30-day cookie; the wallet is only touched
 * here. Works with every wallet lib/wallets.ts finds on the page (Phantom,
 * Solflare, Jupiter, ...): one wallet signs in straight away, several open
 * a short list to pick from (devlog #36).
 *
 * Two methods (devlog #25): the usual free message signature, and - for
 * Ledgers, which often can't sign messages (0x6a81) - a memo transaction
 * the wallet signs but we never send. If the message route fails, the
 * transaction route is offered right there.
 */
export function WalletConnect({
  redirectTo,
  className = "",
  label = "Connect Wallet",
  compact = false,
  quiet = false,
  beside,
}: {
  redirectTo?: string;
  className?: string;
  label?: string;
  /** For the header: just the button. Help text is left out, and the wallet
   *  list or an error opens as a small panel under the button. */
  compact?: boolean;
  /** Outlined, not gold: for a page whose main button is something else. */
  quiet?: boolean;
  /** Something to sit on the button's row, ahead of the help text (the homepage's guest button). */
  beside?: React.ReactNode;
}) {
  const { refresh } = useSession();
  const router = useRouter();
  const wallets = useSiteWallets();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  // Offer the transaction method after a message signature fails.
  const [offerTx, setOfferTx] = useState(false);
  // The wallet list is open, for this sign-in method.
  const [picking, setPicking] = useState<Method | null>(null);
  // The wallet in use, for the button text and the transaction retry.
  const [active, setActive] = useState<SiteWallet | null>(null);
  const inFlight = useRef(false);

  // Detect phones after mount (avoids a hydration mismatch).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobile(isMobileBrowser());
  }, []);

  const run = useCallback(async (wallet: SiteWallet, method: Method = "message") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPicking(null);
    setActive(wallet);
    setError(null);
    try {
      setStatus("connecting");
      const address = await wallet.connect();

      setStatus("verifying");
      const nonceRes = await fetch("/api/auth/nonce", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: address, mode: method }),
      });
      if (!nonceRes.ok) throw new Error("Could not start sign-in");
      const { message, challengeToken, blockhash } = await nonceRes.json();

      setStatus("signing");
      let proof: { signature: string } | { transaction: string };
      try {
        if (method === "tx") {
          // Memo-only transaction carrying the sign-in text. Signed, never
          // sent - see verifySignInTransaction for what the server accepts.
          // The chain library is fetched here, for the one sign-in path that builds a transaction:
          // this button is in the header of every page, and nobody else needs it.
          const { PublicKey, Transaction, TransactionInstruction } = await import("@solana/web3.js");
          const tx = new Transaction({ feePayer: new PublicKey(address), recentBlockhash: blockhash }).add(
            new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [], data: Buffer.from(message, "utf8") }),
          );
          const signed = await wallet.signTransaction(address, tx);
          proof = { transaction: signed.serialize({ requireAllSignatures: true, verifySignatures: false }).toString("base64") };
        } else {
          proof = { signature: bs58.encode(await wallet.signMessage(address, message)) };
        }
      } catch (e) {
        // A wallet that can't sign messages (Ledger 0x6a81 and friends):
        // offer the transaction method instead of a dead end.
        if (method === "message" && !isRejection(e instanceof Error ? e.message : "")) setOfferTx(true);
        throw e;
      }

      setStatus("verifying");
      const verifyRes = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: address, challengeToken, ...proof }),
      });
      if (!verifyRes.ok) {
        const { error: msg } = await verifyRes.json().catch(() => ({}));
        if (method === "message") setOfferTx(true);
        throw new Error(msg || "Verification failed");
      }
      setOfferTx(false);
      rememberSignInWallet(wallet.id);

      await refresh();
      const nextParam = new URLSearchParams(window.location.search).get("next");
      router.push(redirectTo ?? nextParam ?? "/dashboard");
      router.refresh();
      setStatus("idle");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sign-in failed";
      if (isRejection(msg)) {
        setStatus("idle");
        setError(null);
      } else {
        setStatus("error");
        setError(msg);
      }
    } finally {
      inFlight.current = false;
    }
  }, [refresh, redirectTo, router]);

  /** One wallet: go. Several: let the player pick. */
  const begin = (method: Method) => {
    setError(null);
    if (wallets.length === 1) return void run(wallets[0], method);
    // After a failed message signature, retry the same wallet.
    if (method === "tx" && offerTx && active && wallets.includes(active)) return void run(active, "tx");
    setPicking((open) => (open === method ? null : method));
  };

  const busy =
    status === "connecting" || status === "signing" || status === "verifying";
  const name = active?.name ?? "your wallet";
  const text =
    status === "connecting"
      ? `Opening ${name}…`
      : status === "signing"
        ? `Approve in ${name}…`
        : status === "verifying"
          ? "Verifying…"
          : label;

  const tone = quiet ? "btn-neon" : "btn-primary";

  // Phone browser with no wallet inside it: reopen this page in a wallet
  // app's own browser, where the wallet is available.
  if (wallets.length === 0 && mobile) {
    const reopenHelp = (
      <p className="mt-2 text-xs text-muted">
        Reopens this page inside the wallet app, then connect there. Using Jupiter or another wallet? Open
        this site in that app&apos;s browser.
      </p>
    );
    // Header (tablets, phones held sideways): one small button, and the two
    // ways in open as a panel under it, like the wallet list does.
    if (compact) {
      return (
        <div className={`relative ${className}`}>
          <button
            className={`btn ${tone} !px-4 !py-2 !text-[0.72rem]`}
            aria-expanded={picking !== null}
            onClick={() => setPicking((open) => (open ? null : "message"))}
          >
            {label}
          </button>
          {picking && (
            <div className="hud-panel absolute right-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] p-3 text-left">
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-neon !px-3 !py-2 !text-[0.72rem]" onClick={openInPhantomBrowser}>
                  Open in Phantom
                </button>
                <button className="btn btn-neon !px-3 !py-2 !text-[0.72rem]" onClick={openInSolflareBrowser}>
                  Open in Solflare
                </button>
              </div>
              {reopenHelp}
            </div>
          )}
        </div>
      );
    }
    return (
      <div className={className}>
        <div className="flex flex-wrap gap-2">
          <button className={`btn ${tone}`} onClick={openInPhantomBrowser}>
            Open in Phantom
          </button>
          <button className={`btn ${tone}`} onClick={openInSolflareBrowser}>
            Open in Solflare
          </button>
          {beside}
        </div>
        {reopenHelp}
      </div>
    );
  }

  const showExtras = !compact || (!busy && (picking !== null || offerTx)) || error !== null;

  const mainButton = (
    <button
      className={`btn ${tone} ${compact ? "!px-4 !py-2 !text-[0.72rem]" : beside ? "" : "w-full sm:w-auto"}`}
      disabled={busy}
      aria-expanded={wallets.length > 1 ? picking !== null : undefined}
      onClick={() => {
        if (wallets.length === 0) {
          setStatus("error");
          setError(
            "No wallet detected on this page. Open chrome://extensions, make sure Phantom, Solflare or Jupiter is enabled with site access 'On all sites', unlock it, then reload. (Not an incognito window.)",
          );
          return;
        }
        begin("message");
      }}
    >
      {busy && <Spinner />}
      {text}
    </button>
  );

  return (
    <div className={`${compact ? "relative " : ""}${className}`}>
      {beside ? (
        <div className="flex flex-wrap items-center gap-3">
          {mainButton}
          {beside}
        </div>
      ) : (
        mainButton
      )}
      {showExtras && (
      <div className={compact ? "hud-panel absolute right-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] p-3 pt-1 text-left" : undefined}>
      {!busy && picking && wallets.length > 1 && (
        <div className="mt-2 max-w-sm border p-2" style={{ borderColor: "var(--hud-edge)" }}>
          <p className="px-1 pb-1 text-xs text-muted">
            {picking === "tx" ? "Sign in with a transaction using:" : "Choose your wallet:"}
          </p>
          <ul className="flex flex-col gap-1">
            {wallets.map((w) => (
              <li key={w.id}>
                <button
                  type="button"
                  className="btn btn-ghost flex w-full items-center justify-start gap-2 px-3 py-2 text-sm"
                  onClick={() => void run(w, picking)}
                >
                  {w.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={w.icon} alt="" width={20} height={20} className="h-5 w-5 rounded" />
                  ) : (
                    <span className="h-5 w-5" />
                  )}
                  {w.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!busy && !compact && (
        <p className="mt-2 text-xs text-muted">
          {wallets.length > 0 ? (
            "One free signature to sign in. No transaction."
          ) : (
            <>
              No wallet? Get{" "}
              <a href={PHANTOM_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="underline">
                Phantom
              </a>{" "}
              or{" "}
              <a href={SOLFLARE_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="underline">
                Solflare
              </a>
              , then reload. Jupiter works too.
            </>
          )}
        </p>
      )}
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      {!busy && wallets.length > 0 && (
        offerTx ? (
          <div className="mt-2 max-w-sm border p-3 text-sm" style={{ borderColor: "var(--hud-edge)" }}>
            <p className="text-muted">
              Your wallet couldn&apos;t sign the sign-in message. This is common with Ledger. Sign in with a
              transaction instead: you approve it on your device, but it is never sent and costs nothing.
            </p>
            <button type="button" className="btn btn-primary mt-2" onClick={() => begin("tx")}>
              Sign in with a transaction
            </button>
          </div>
        ) : compact ? null : (
          <button
            type="button"
            className="mt-1 text-xs text-muted underline hover:text-foreground"
            onClick={() => begin("tx")}
          >
            Using a Ledger? Sign in with a transaction
          </button>
        )
      )}
      </div>
      )}
    </div>
  );
}

function Spinner() {
  return (
    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
  );
}
