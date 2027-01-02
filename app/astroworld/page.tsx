import type { Metadata, Viewport } from "next";
import { ARENA_MATCH } from "@chimp-arena/shared";
import { JsonLd } from "@/components/json-ld";
import { ASTROWORLD_GAME_DATA } from "@/lib/astroworld-page";
import { AstroworldClient } from "./astroworld-client";
import { AstroworldIntro } from "./intro";

export const metadata: Metadata = {
  // What people type into a search box, not only the game's name.
  title: "Astroworld: free 3D multiplayer browser game",
  description: `Play Astroworld, the Astrochimpz 3D multiplayer game, free in your browser. ${ARENA_MATCH.liveMs / 60_000}-minute Arena matches, Glory ranks and an open world. Beta, no download.`,
  // Hidden from search engines while it was a private build (2026-11-21);
  // the beta has been public since 2026-12-23, so it is listed now.
  alternates: { canonical: "/astroworld" },
};

// A game screen, not a document: two fingers on the glass must never zoom the page.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function AstroworldPage() {
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", ...ASTROWORLD_GAME_DATA }} />
      {/* The loading screen. It fills the window from the first byte, like the game will, so the
          site header underneath is never seen or tapped by mistake. At the top, what the game is
          doing (astroworld-client.tsx); under it, what the game is, in words (intro.tsx). When the
          game is up it is drawn over all of this and the words stay in the page beneath it. */}
      <div className="fixed inset-0 z-[1000] flex flex-col bg-[#07051a] text-white">
        <AstroworldClient />
        <AstroworldIntro />
      </div>
    </>
  );
}
