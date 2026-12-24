import type { Metadata, Viewport } from "next";
import { AstroworldClient } from "./astroworld-client";

export const metadata: Metadata = {
  title: "Astroworld (beta)",
  description: "Fight in the Arena and explore Astroworld: the live multiplayer game of the Astrochimpz.",
  robots: { index: false, follow: false },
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
