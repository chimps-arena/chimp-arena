/**
 * Landmarks in the wild: one at each named crater, so the places on the map
 * are places you can see and steer by. Each sends a coloured beam into the
 * sky (red, amber, cyan) that's visible from across the world.
 *
 * Shared because they're solid: the game walks you round them and the server
 * stops bullets at them (see landmarkCovers).
 */
import { CRATERS, groundHeight } from "./terrain";
import type { Cover } from "./world-layout";

export interface Landmark {
  id: "wreck" | "survey" | "crystals";
  name: string;
  /** One line for the map and the sign. */
  blurb: string;
  x: number;
  z: number;
  /** Beam colour. */
  beam: string;
  /** Map icon. */
  icon: string;
}

const crater = (name: string) => CRATERS.find((c) => c.name === name)!;
const oldStrike = crater("Old Strike Crater");
const greyExpanse = crater("Grey Expanse Crater");
const deepBasin = crater("Deep Basin");

// The survey station sits on Grey Expanse's rim, on the side facing the Core.
const toCore = Math.atan2(-greyExpanse.x, -greyExpanse.z);

export const LANDMARKS: Landmark[] = [
  {
    id: "wreck",
    name: "The Starliner Wreck",
    blurb: "A passenger liner that came down in Old Strike Crater. Still smoking.",
    x: oldStrike.x,
    z: oldStrike.z,
    beam: "#ff3b3b",
    icon: "🛸",
  },
  {
    id: "survey",
    name: "Grey Expanse Survey Station",
    blurb: "An old crystal survey post on the crater rim. Nobody answers the radio.",
    x: greyExpanse.x + Math.sin(toCore) * greyExpanse.r,
    z: greyExpanse.z + Math.cos(toCore) * greyExpanse.r,
    beam: "#ffb020",
    icon: "📡",
  },
  {
    id: "crystals",
    name: "The Crystal Garden",
    blurb: "Raw Void Crystal breaking the surface of Deep Basin. Don't touch.",
    x: deepBasin.x,
    z: deepBasin.z,
    beam: "#38e8ff",
    icon: "💎",
  },
];

/** Wreck layout (landmark space): hull length, heading, and where it lies. */
export const WRECK = { length: 64, heading: 0.65, tilt: 0.16, roll: -0.22 };

/** Crystal clusters (landmark space): [x, z, height, lean]. The big ones are solid. */
export const CRYSTALS: [number, number, number, number][] = [
  [0, 0, 22, 0],
  [9, 5, 13, 0.3],
  [-8, 7, 15, -0.28],
  [4, -10, 11, 0.22],
  [-11, -6, 9, -0.35],
  [17, -4, 7, 0.45],
  [-3, 17, 8, 0.15],
  [-18, 3, 6, -0.5],
  [13, 14, 6, 0.4],
  [6, 21, 4.5, 0.3],
  [-15, -16, 5, -0.25],
  [21, 8, 4, 0.55],
];

/** Solid parts of the landmarks, in world space: walking and bullets both stop here. Heights are absolute (ground + height). */
export function landmarkCovers(): Cover[] {
  const out: Cover[] = [];
  for (const l of LANDMARKS) {
    if (l.id === "wreck") {
      // Three circles along the hull.
      const dx = Math.sin(WRECK.heading);
      const dz = Math.cos(WRECK.heading);
      for (const t of [-0.32, 0, 0.32]) {
        const x = l.x + dx * t * WRECK.length;
        const z = l.z + dz * t * WRECK.length;
        out.push([x, z, 7.5, groundHeight(x, z) + 16]);
      }
    } else if (l.id === "survey") {
      out.push([l.x, l.z, 5.5, groundHeight(l.x, l.z) + 8], [l.x + 7, l.z - 4, 1.4, groundHeight(l.x + 7, l.z - 4) + 26]);
    } else {
      for (const [x, z, h] of CRYSTALS) if (h >= 9) out.push([l.x + x, l.z + z, h * 0.16 + 0.8, groundHeight(l.x + x, l.z + z) + h]);
    }
  }
  return out;
}
