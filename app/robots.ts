import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // APIs, admin tools, the team dev log and logged-in-only pages
      // "/astroworld/" (with the slash) is the game's build and preview tools; the game itself, /astroworld, stays open
      disallow: ["/api/", "/admin/", "/devlog", "/dashboard", "/missions/", "/bank", "/my-assets", "/crews", "/astroworld/"],
    },
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
    host: SITE_ORIGIN,
  };
}
