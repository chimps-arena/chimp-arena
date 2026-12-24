"use client";

import { usePathname } from "next/navigation";
import { SceneBg } from "@/components/scene-bg";

/**
 * One route-aware scene background, mounted once in the root layout.
 * Only entry/marketing routes get one — working screens stay clean.
 */
const SCENES: Record<
  string,
  { src: string; objectPosition?: string; opacity?: number }
> = {
  // Empty for now: the old scenes (public/scenes) are orange and blue and
  // fight the purple and gold brand look. Add wide purple scene art here
  // when it arrives, e.g. "/mint": { src: "/scenes/mint.jpg", opacity: 0.5 }.
};

export function AppScene() {
  const pathname = usePathname();
  const scene = SCENES[pathname];
  if (!scene) return null;
  return <SceneBg key={pathname} {...scene} />;
}
