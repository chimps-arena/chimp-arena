"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { markStage } from "@/components/astroworld/load-report";
import { useSession } from "@/components/session-provider";

// While the game downloads. It already fills the window, like the game will,
// so the site header underneath is never seen or tapped by mistake.
const Placeholder = () => (
  <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-4 bg-[#07051a] text-white">
    <div className="h-10 w-10 animate-spin rounded-full border-4 border-violet-400/30 border-t-violet-300" />
    <div className="text-center">
      <div className="text-sm font-black uppercase tracking-[0.3em] text-violet-200">Astroworld</div>
      <div className="mt-1 text-xs text-white/60">Loading the game…</div>
    </div>
  </div>
);

// WebGL + websockets: client-only, and kept out of every other page's bundle.
const HubScene = dynamic(() => import("@/components/astroworld/hub-scene").then((m) => m.HubScene), {
  ssr: false,
  loading: Placeholder,
});

export function AstroworldClient() {
  const { me, loading } = useSession();
  // The visit's note starts here, before the game itself has downloaded: a phone that gives up
  // during that download is then on record too.
  useEffect(() => markStage("open"), []);
  // Wait for the session so we join once, under the player's handle, instead
  // of joining anonymously and then reconnecting when the name arrives.
  if (loading) return <Placeholder />;
  return <HubScene playerName={me?.player?.handle} loggedIn={!!me?.player} />;
}
