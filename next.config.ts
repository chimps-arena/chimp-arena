import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @chimp-arena/shared ships raw TS source (no build step) - this tells
  // Next.js to run it through its own transpiler like any other app code,
  // same as every monorepo workspace package.
  transpilePackages: ["@chimp-arena/shared"],
  // Dev log screenshots go up through a Server Action (app/devlog). Vercel
  // caps a request at 4.5 MB; the page shrinks images to fit under this.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  // The game's models and pictures live in /public, where the default is "ask the server every
  // time": a returning player's phone re-checked every model before each match could start.
  // These files only change with a deploy, so the browser may keep them for a day, and for a
  // week after that use its copy at once while it fetches a newer one in the background.
  // (Not the model list, /models/characters/index.json, or the news feed: those stay fresh.)
  headers() {
    const keep = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];
    return [
      { source: "/models/:file(.*\\.glb)", headers: keep },
      { source: "/astroworld/faces/:file*", headers: keep },
      { source: "/nft-thumbs/:file*", headers: keep },
      // the phone-sized copies of the world's own pictures (scripts/make-lite-models.mjs)
      { source: "/astroworld/:place/lite/:file*", headers: keep },
    ];
  },
};

export default nextConfig;
