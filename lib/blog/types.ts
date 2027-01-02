import type { ReactNode } from "react";

/**
 * A blog post. Posts are code, not database rows: each is a file in
 * lib/blog/posts, reviewed and released like any other change, so nothing
 * goes on the public site that has not been through a commit.
 *
 * Writing rules (the reasons are legal as much as editorial):
 * - Only what a visitor can do or check today. Planned things are called planned.
 * - No promise of earnings, price or profit, in any wording. $CHIMP is described by what it is used for.
 * - Numbers come from the code or the chain, and the post links to where a reader can check them.
 */
export interface Post {
  /** The address: /blog/<slug>. Never change one after it is published. */
  slug: string;
  /** The page's main heading, and its title in search results. */
  title: string;
  /** One or two sentences: the search result's snippet and the card on /blog. */
  description: string;
  /** A short label over the card. */
  tag: string;
  /** Days as "2026-12-31", UTC. `updated` only when the facts in the post changed. */
  published: string;
  updated?: string;
  /** Minutes to read, rounded. */
  minutes: number;
  image: {
    src: string;
    width: number;
    height: number;
    alt: string;
    /** Where to hold the picture when a frame crops it: a CSS object-position. */
    focus?: string;
  };
  /** True where the post talks about buying or holding the token: adds the risk line under it. */
  token?: boolean;
  Body: () => ReactNode;
}
