"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { preconnect } from "react-dom";
import { beginVisit } from "@/components/astroworld/load-report";
import { SERVER_URL } from "@/components/astroworld/server-url";
import { SlowNote } from "@/components/astroworld/slow-note";
import { useSession } from "@/components/session-provider";

// While the game downloads: the top line of the page's loading screen (page.tsx), which already
// fills the window like the game will. The words about the game under it belong to the page and
// stay; this line goes when the game is up.
const Placeholder = () => (
  <div role="status" className="shrink-0 border-b border-white/10 px-4 py-3">
    <div className="flex items-center justify-center gap-3">
      <div className="h-8 w-8 shrink-0 animate-spin rounded-full border-4 border-violet-400/30 border-t-violet-300" />
      <div>
        <div className="text-sm font-black uppercase tracking-[0.3em] text-violet-200">Astroworld</div>
        <div className="mt-0.5 text-xs text-white/60">Loading the game…</div>
      </div>
    </div>
    <SlowNote>Still downloading the game. On a slow connection the first visit can take a minute or more; the next one is much quicker.</SlowNote>
  </div>
);

// WebGL + websockets: client-only, and kept out of every other page's bundle.
const loadGame = () => import("@/components/astroworld/hub-scene").then((m) => m.HubScene);
const HubScene = dynamic(loadGame, {
  ssr: false,
  loading: Placeholder,
});

export function AstroworldClient() {
  const { me, loading } = useSession();
  // The visit's note starts here, before the game itself has downloaded: a phone that gives up
  // during that download is then on record too.
  // (Not markStage("open"): when the player comes back from another page of the site the game
  // is already downloaded, so it mounts in the same pass and its own "door" would be overwritten.)
  useEffect(() => beginVisit(), []);
  // Two head starts, taken while the session is still being checked: the game's own code starts
  // downloading now (not after the session answers), and the browser opens its connection to the
  // game server, so joining a match later does not begin with a handshake.
  useEffect(() => void loadGame().catch(() => {}), []);
  // Both kinds: the join's permission check travels without cookies, the join itself with them (see keepServerWarm).
  preconnect(SERVER_URL);
  preconnect(SERVER_URL, { crossOrigin: "anonymous" });
  // Wait for the session so we join once, under the player's handle, instead
  // of joining anonymously and then reconnecting when the name arrives.
  if (loading) return <Placeholder />;
  return <HubScene playerName={me?.player?.handle} loggedIn={!!me?.player} />;
}
