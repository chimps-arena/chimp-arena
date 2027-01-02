import { SITE_ORIGIN } from "@/lib/site";

/**
 * The game as schema.org data, for search engines. The homepage and the
 * game's own page both print it, so the two cannot disagree. Only things a
 * visitor can check on the site itself.
 */
export const ASTROWORLD_GAME_DATA = {
  "@type": "VideoGame",
  "@id": `${SITE_ORIGIN}/astroworld#game`,
  name: "Astroworld",
  url: `${SITE_ORIGIN}/astroworld`,
  description: "Fight in the Arena and explore Astroworld: the live multiplayer game of the Astrochimpz.",
  image: `${SITE_ORIGIN}/og.jpg`,
  gamePlatform: "Web browser",
  applicationCategory: "Game",
  playMode: "MultiPlayer",
  publisher: { "@id": `${SITE_ORIGIN}/#organization` },
};
