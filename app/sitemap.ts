import type { MetadataRoute } from "next";
import { POSTS } from "@/lib/blog";
import { PUBLIC_PAGES, SITE_ORIGIN } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const newestPost = POSTS.map((p) => p.updated ?? p.published).sort().at(-1);
  const pages: MetadataRoute.Sitemap = PUBLIC_PAGES.map((p) => ({
    url: `${SITE_ORIGIN}${p.path === "/" ? "" : p.path}`,
    changeFrequency: "weekly",
    priority: p.priority,
    // The blog's front page changes exactly when a post does.
    ...(p.path === "/blog" && newestPost ? { lastModified: newestPost } : {}),
  }));
  const posts: MetadataRoute.Sitemap = POSTS.map((p) => ({
    url: `${SITE_ORIGIN}/blog/${p.slug}`,
    lastModified: p.updated ?? p.published,
    changeFrequency: "monthly",
    priority: 0.6,
  }));
  return [...pages, ...posts];
}
