"use client";

import dynamic from "next/dynamic";

// Real WebGL (react-three-fiber) scene, same reasoning as the mining
// minigame page - load client-only so SSR/static-prerender never touches
// three.js/canvas context creation.
const MiningWorld = dynamic(
  () => import("@/components/world/world-client").then((m) => m.MiningWorld),
  { ssr: false, loading: () => <div className="card h-[70vh] animate-pulse" /> },
);

export default function WorldPage() {
  return <MiningWorld />;
}
