import type { Metadata, Viewport } from "next";
import { AstroworldClient } from "./astroworld-client";

export const metadata: Metadata = {
  title: "Astroworld (beta)",
  description: "Fight in the Arena and explore Astroworld: the live multiplayer game of the Astrochimpz.",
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
    <div className="mx-auto w-full max-w-7xl px-3 py-4">
      <AstroworldClient />
    </div>
  );
}
