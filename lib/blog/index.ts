import type { Post } from "./types";
import { post as whatIs } from "./posts/what-is-astrochimpz";
import { post as howToPlay } from "./posts/how-to-play-astroworld-arena";
import { post as howToBuy } from "./posts/how-to-buy-chimp-on-solana";
import { post as nfts } from "./posts/astrochimp-nfts-explained";
import { post as tokenomics } from "./posts/chimp-tokenomics-supply-locks-vesting";
import { post as crews } from "./posts/crews-and-the-weekly-crew-race";

export type { Post } from "./types";

/**
 * Every published post. To add one: write lib/blog/posts/<slug>.tsx, import
 * it here and put it in this list. The blog page, the post's own page, the
 * sitemap and the RSS feed all read from here.
 *
 * Newest first; posts of the same day keep the order written here (the one
 * a new reader should start with comes first).
 */
const ALL: Post[] = [whatIs, howToPlay, howToBuy, nfts, tokenomics, crews];

export const POSTS: Post[] = ALL.map((post, i) => ({ post, i }))
  .sort((a, b) => b.post.published.localeCompare(a.post.published) || a.i - b.i)
  .map((x) => x.post);

export const postBySlug = (slug: string): Post | undefined => POSTS.find((p) => p.slug === slug);

/** "December 31, 2026" from "2026-12-31", the same on the server and in every browser. */
export function postDate(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}
