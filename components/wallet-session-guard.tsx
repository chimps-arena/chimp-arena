"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import bs58 from "bs58";
import { useSession } from "@/components/session-provider";
import { shortWallet } from "@/lib/format";
import { signInWalletId, useSiteWallets } from "@/lib/wallets";

/**
 * Banner shown when the account currently selected in the wallet the player
 * signed in with differs from the logged-in player (they switched accounts
 * in the wallet). One-click re-auth to the now-selected account, or log out.
 * Only that one wallet is watched: another wallet installed alongside it,
 * holding a different account, is not a mismatch.
 */
export function WalletSessionGuard() {
  const { me, refresh, logout } = useSession();
  const wallets = useSiteWallets();
  const [walletId, setWalletId] = useState("phantom");
  const wallet = wallets.find((w) => w.id === walletId) ?? null;
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    // Which wallet this session was signed in with (browser storage, so it
    // is read after mount; re-read when the session changes).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWalletId(signInWalletId());
  }, [me?.player?.wallet]);

  useEffect(() => {
    // Sync the wallet's exposed accounts into React state.
    const sync = () => setSelected(wallet ? wallet.addresses() : []);
    sync();
    if (!wallet) return;
    const off = wallet.onChange(sync);
    window.addEventListener("focus", sync);
    return () => {
      off();
      window.removeEventListener("focus", sync);
    };
  }, [wallet]);

  const sessionWallet = me?.player?.wallet ?? null;
  // A wallet can expose several accounts; it is a mismatch only when none
  // of them is the signed-in one.
  const connectedWallet = sessionWallet && selected.includes(sessionWallet) ? sessionWallet : (selected[0] ?? null);
  const mismatch =
    !!sessionWallet && !!connectedWallet && sessionWallet !== connectedWallet;

  const reauth = useCallback(async () => {
    if (!wallet || !connectedWallet || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const nonceRes = await fetch("/api/auth/nonce", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: connectedWallet }),
      });
      if (!nonceRes.ok) throw new Error("Could not start sign-in");
      const { message, challengeToken } = await nonceRes.json();
      const signature = await wallet.signMessage(connectedWallet, message);
      const verifyRes = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          wallet: connectedWallet,
          signature: bs58.encode(signature),
          challengeToken,
        }),
      });
      if (!verifyRes.ok) {
        const { error: msg } = await verifyRes.json().catch(() => ({}));
        throw new Error(msg || "Verification failed");
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Re-auth failed");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }, [wallet, connectedWallet, refresh]);

  if (!mismatch) return null;

  return (
    <div className="border-b border-bad/40 bg-bad/10 px-4 py-2 text-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
        <span>
          Signed in as{" "}
          <span className="mono">{shortWallet(sessionWallet!)}</span> but{" "}
          <span className="mono">{shortWallet(connectedWallet!)}</span> is
          selected in {wallet?.name ?? "your wallet"}.
        </span>
        <button
          onClick={reauth}
          disabled={busy}
          className="btn btn-primary px-3 py-1 text-xs"
        >
          {busy ? "Signing…" : "Switch to selected wallet"}
        </button>
        <button
          onClick={() => logout()}
          className="btn btn-ghost px-3 py-1 text-xs"
        >
          Log out
        </button>
        {error && <span className="text-bad">{error}</span>}
      </div>
    </div>
  );
}
