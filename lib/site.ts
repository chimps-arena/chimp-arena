/**
 * The public site's address and name for search engines and link previews
 * (titles, canonical links, sitemap, robots). Deliberately separate from
 * NEXT_PUBLIC_SITE_URL, which is baked into NFT metadata links at mint time
 * and must keep working on the old vercel.app domain.
 */
export const SITE_ORIGIN = "https://astrochimpz.com";
export const SITE_NAME = "Astrochimpz";
export const SITE_DESCRIPTION =
  "Astrochimpz is a space game on Solana. Run daily missions, rep your crew, mint Astrochimp NFTs and own property in the Belt with $CHIMP.";

// The picture a shared link shows (scripts/make-share-art.mjs). X, Telegram and
// the rest keep their own copy of a picture until its address changes, so
// raise the number when the picture is redrawn.
export const SHARE_PICTURE = {
  url: "/og.jpg?v=2",
  width: 1200,
  height: 630,
  alt: "Three Astrochimpz characters beside the crown mark and the words Astrochimpz, Chimp Arena",
};

/**
 * Google Analytics 4 measurement ID ("G-XXXXXXXXXX", from Admin > Data
 * streams in Google Analytics). It is not a secret: it is printed in every
 * page's source. Empty means analytics is off and no Google script loads.
 * NEXT_PUBLIC_GA_ID on Vercel, when set, wins over the value written here.
 */
const GA_ID_IN_CODE = "G-QXY3DDK8HG";
export const GA_MEASUREMENT_ID = (process.env.NEXT_PUBLIC_GA_ID || GA_ID_IN_CODE).trim();

/**
 * The code from Google Search Console's "HTML tag" way of proving the site
 * is ours (only the content="..." part). Also not a secret. Empty = no tag.
 * NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION on Vercel wins over the value here.
 */
const GOOGLE_VERIFICATION_IN_CODE = "";
export const GOOGLE_SITE_VERIFICATION = (
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || GOOGLE_VERIFICATION_IN_CODE
).trim();

/** The same proof for Bing Webmaster Tools (its "meta tag" option). */
const BING_VERIFICATION_IN_CODE = "";
export const BING_SITE_VERIFICATION = (
  process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION || BING_VERIFICATION_IN_CODE
).trim();

/**
 * Public pages, for the sitemap. Blog posts add themselves (app/sitemap.ts).
 * A page belongs here only if a visitor who is not signed in can read it.
 */
export const PUBLIC_PAGES: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/astroworld", priority: 0.9 },
  { path: "/mint", priority: 0.9 },
  { path: "/market", priority: 0.8 },
  { path: "/blog", priority: 0.8 },
  { path: "/leaderboard", priority: 0.7 },
  { path: "/whitepaper", priority: 0.7 },
  { path: "/fairness", priority: 0.5 },
  { path: "/logo", priority: 0.4 },
  { path: "/legal", priority: 0.3 },
  { path: "/legal/mint-license", priority: 0.3 },
];
