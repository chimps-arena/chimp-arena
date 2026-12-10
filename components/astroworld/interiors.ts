/**
 * Walk-in buildings. A normal building is one solid circle you walk around
 * (shared buildingCover). A building listed here has real walls instead, so you
 * can go through its door and stand inside, and the camera stays in the room
 * with you.
 *
 * Client only: the server uses these lots' ordinary cover for bullets, and the
 * walk-in venues are all in the Core, where weapons are holstered.
 *
 * Coordinates are metres in the building's own space (the space its model is
 * drawn in: centred on x/z, front facing +z), the same numbers the venue's
 * component uses.
 */
import type * as THREE from "three";

type Seg = readonly [x1: number, z1: number, x2: number, z2: number];
type Post = readonly [x: number, z: number, r: number];
type Room = { x: readonly [number, number]; z: readonly [number, number]; top: number };
export type Interior = { walls: readonly Seg[]; posts: readonly Post[]; rooms: readonly Room[] };

/** Half the thickness of a wall, metres. */
const WALL = 0.12;
/** Buildings are drawn this far back from the middle of their lot (see buildings.tsx). */
const LOT_Z = -1.5;

const rect = (x0: number, x1: number, z0: number, z1: number): Seg[] => [
  [x0, z0, x1, z0],
  [x1, z0, x1, z1],
  [x1, z1, x0, z1],
  [x0, z1, x0, z0],
];

/**
 * Neon Cantina (see neon-cantina-room.tsx): the Story Room behind the bar,
 * entered by the door in the left wall, and the terrace in front, where you can
 * now walk up to the stools.
 */
const NEON_CANTINA: Interior = {
  walls: [
    // outer shell; the gap in the left wall is the door (wider than it looks, so a body fits through)
    [-5.35, 3.15, -5.35, -0.7],
    [-5.35, -2.95, -5.35, -5.17],
    [-5.35, -5.17, 5.35, -5.17],
    [5.35, -5.17, 5.35, 3.15],
    // wall between the bar and the room
    [-5.35, -0.92, 5.35, -0.92],
    // the bar front, and the flight cases either side of it
    [-5.35, 3.15, 5.35, 3.15],
    [-4.4, 3.15, -4.4, 4.2],
    [-4.4, 4.2, -5.9, 4.2],
    ...rect(4.0, 5.0, 3.15, 3.7),
    // three booths along the windows
    ...[-3.2, 0, 3.2].flatMap((cx) => [
      [cx - 1.3, -5.17, cx - 1.3, -3.6] as Seg,
      [cx - 1.3, -3.6, cx + 1.3, -3.6] as Seg,
      [cx + 1.3, -3.6, cx + 1.3, -5.17] as Seg,
    ]),
  ],
  posts: [
    ...[-3.2, -1.6, 0, 1.6, 3.2].map((x): Post => [x, 3.94, 0.36]), // the five named stools
    [4.72, -2.2, 0.5], // jukebox
  ],
  rooms: [{ x: [-5.2, 5.2], z: [-5.05, -0.97], top: 3.35 }],
};

export const INTERIORS: Partial<Record<string, Interior>> = {
  "core-nc4": NEON_CANTINA,
};

export const hasInterior = (propertyId: string) => propertyId in INTERIORS;

type Placed = { x: number; z: number; cos: number; sin: number; def: Interior; segs: number[]; posts: number[] };
let placed: Placed[] = [];

/** Call when the world's lots are laid out: fixes each walk-in building's walls in world space. */
export function placeInteriors(places: ReadonlyMap<string, { x: number; z: number; ry: number }>) {
  placed = [];
  for (const [id, def] of Object.entries(INTERIORS)) {
    const at = places.get(id);
    if (!at || !def) continue;
    const cos = Math.cos(at.ry), sin = Math.sin(at.ry);
    const world = (bx: number, bz: number) => {
      const lz = bz + LOT_Z;
      return [at.x + bx * cos + lz * sin, at.z - bx * sin + lz * cos];
    };
    placed.push({
      x: at.x,
      z: at.z,
      cos,
      sin,
      def,
      segs: def.walls.flatMap(([x1, z1, x2, z2]) => [...world(x1, z1), ...world(x2, z2)]),
      posts: def.posts.flatMap(([x, z, r]) => [...world(x, z), r]),
    });
  }
}

/** Everything a walk-in building blocks is within this distance of its lot's middle. */
const REACH = 12;

/** Moves a body of radius `r` out of any wall or post it overlaps. Changes `p` in place. */
export function pushOutOfWalls(p: { x: number; z: number }, r: number) {
  for (const b of placed) {
    if (Math.abs(p.x - b.x) > REACH || Math.abs(p.z - b.z) > REACH) continue;
    const min = r + WALL;
    // Twice, so a body pushed out of one wall into another at a corner is pushed out of both.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < b.segs.length; i += 4) {
        const ax = b.segs[i], az = b.segs[i + 1];
        const ex = b.segs[i + 2] - ax, ez = b.segs[i + 3] - az;
        const t = Math.max(0, Math.min(1, ((p.x - ax) * ex + (p.z - az) * ez) / (ex * ex + ez * ez)));
        const dx = p.x - (ax + ex * t), dz = p.z - (az + ez * t);
        const d = Math.hypot(dx, dz);
        if (d < min && d > 1e-6) {
          p.x += (dx / d) * (min - d);
          p.z += (dz / d) * (min - d);
        }
      }
    }
    for (let i = 0; i < b.posts.length; i += 3) {
      const dx = p.x - b.posts[i], dz = p.z - b.posts[i + 1];
      const d = Math.hypot(dx, dz);
      const m = b.posts[i + 2] + r;
      if (d < m && d > 1e-6) {
        p.x = b.posts[i] + (dx / d) * m;
        p.z = b.posts[i + 1] + (dz / d) * m;
      }
    }
  }
}

/** Gap kept between the camera and a room's walls and ceiling. */
const CAM_GAP = 0.22;

/**
 * While the player (`pivot`, at eye height) is inside a room, pulls the camera
 * (`desired`) in along its line to the player until it is inside the room too.
 * `floorY` is the ground height there. Changes `desired` in place.
 */
export function keepCameraInRoom(pivot: THREE.Vector3, desired: THREE.Vector3, floorY: number) {
  for (const b of placed) {
    if (Math.abs(pivot.x - b.x) > REACH || Math.abs(pivot.z - b.z) > REACH) continue;
    // world -> building space
    const local = (v: THREE.Vector3): [number, number] => {
      const dx = v.x - b.x, dz = v.z - b.z;
      return [dx * b.cos - dz * b.sin, dx * b.sin + dz * b.cos - LOT_Z];
    };
    const [px, pz] = local(pivot);
    for (const room of b.def.rooms) {
      if (px < room.x[0] || px > room.x[1] || pz < room.z[0] || pz > room.z[1]) continue;
      const [cx, cz] = local(desired);
      let t = 1;
      const limit = (from: number, to: number, lo: number, hi: number) => {
        if (to > hi) t = Math.min(t, Math.max(0, (hi - from) / (to - from)));
        else if (to < lo) t = Math.min(t, Math.max(0, (lo - from) / (to - from)));
      };
      limit(px, cx, room.x[0] + CAM_GAP, room.x[1] - CAM_GAP);
      limit(pz, cz, room.z[0] + CAM_GAP, room.z[1] - CAM_GAP);
      limit(pivot.y, desired.y, -Infinity, floorY + room.top - CAM_GAP);
      if (t < 1) desired.lerpVectors(pivot, desired, t);
      return;
    }
  }
}
