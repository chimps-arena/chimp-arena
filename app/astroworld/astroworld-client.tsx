"use client";

import dynamic from "next/dynamic";
import { useSession } from "@/components/session-provider";

// While the game downloads. On phones and tablets it already fills the screen,
// like the game will, so the site header underneath can't be tapped by mistake.
const Placeholder = () => (
  <div className="flex h-[calc(100dvh-140px)] min-h-[460px] flex-col items-center justify-center gap-4 rounded-xl bg-[#07051a] text-white [@media(pointer:coarse)]:fixed [@media(pointer:coarse)]:inset-0 [@media(pointer:coarse)]:z-[1000] [@media(pointer:coarse)]:h-auto [@media(pointer:coarse)]:min-h-0 [@media(pointer:coarse)]:rounded-none">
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
  // Wait for the session so we join once, under the player's handle, instead
  // of joining anonymously and then reconnecting when the name arrives.
  if (loading) return <Placeholder />;
  return <HubScene playerName={me?.player?.handle} loggedIn={!!me?.player} />;
}
