"use client";

/**
 * Real property-market properties, standing on their stored plots
 * (migration 0032). Procedural low-poly placeholders, one shape per
 * archetype (shared/properties.ts), built from shared geometries and
 * materials so ~50 visible buildings stay cheap. Each <BuildingShape> case is
 * the swap point for a Tripo/Chalk GLB later - placement, facing, status
 * markers and interaction all live outside it and don't change.
 *
 * Local frame: origin at ground centre, front facing -Z (doors and signs go
 * there), which the seeding script points at the zone's town centre.
 */
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { archetypeFor, heightAt, type BuildingArchetype, type ZoneName } from "@chimp-arena/shared";
import type { WorldProperty } from "@/lib/types";

export const ZONE_ACCENT: Record<ZoneName, string> = {
  "Astroworld Core": "#b38cff",
  "Helios Docks": "#4fe0d2",
  "The Belt": "#ff9a3d",
  "Lunar Rim": "#9fc3ff",
};
const FALLBACK_ACCENT = "#cccccc";

/** Where the status marker floats, per archetype. */
const MARKER_HEIGHT: Record<BuildingArchetype, number> = {
  tower: 31,
  dome: 10,
  hangar: 10,
  block: 9,
  venue: 8,
  industrial: 12,
  rig: 14,
  field: 4,
  outpost: 7,
};

// ---- shared geometry + materials (never per building)
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 16);
const DOME = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const DISH = new THREE.ConeGeometry(1, 1, 16, 1, true);
const DERRICK = new THREE.ConeGeometry(1, 1, 4, 6, true);
const BEAM = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
const MARKER = new THREE.OctahedronGeometry(1, 0);

const mat = (params: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ flatShading: true, ...params });

const WALL = mat({ color: "#cfc6db", roughness: 0.7, metalness: 0.2 });
const WALL_DARK = mat({ color: "#4f4859", roughness: 0.8, metalness: 0.2 });
const ROOF = mat({ color: "#36303f", roughness: 0.9 });
const PLINTH = mat({ color: "#2b2733", roughness: 1 });
const METAL = mat({ color: "#8a8f9c", roughness: 0.4, metalness: 0.7 });
const GLASS = mat({ color: "#1c2a40", emissive: "#3a6fb0", emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.6 });
const DOME_GLASS = mat({
  color: "#9fd7ff",
  emissive: "#2a5a7a",
  emissiveIntensity: 0.4,
  roughness: 0.1,
  metalness: 0.3,
  transparent: true,
  opacity: 0.6,
});
const FIELD_SOIL = mat({ color: "#3b3322", roughness: 1 });
const FIELD_CROP = mat({ color: "#5c7a2e", emissive: "#2a3a10", emissiveIntensity: 0.3, roughness: 1 });
const DERRICK_FRAME = new THREE.MeshStandardMaterial({ color: "#9aa0ad", wireframe: true });

const accentCache = new Map<string, THREE.MeshStandardMaterial>();
function accent(color: string) {
  let m = accentCache.get(color);
  if (!m) {
    m = mat({ color, emissive: color, emissiveIntensity: 1.6, roughness: 0.4 });
    accentCache.set(color, m);
  }
  return m;
}

const beamCache = new Map<string, THREE.MeshBasicMaterial>();
function beamMaterial(color: string, opacity: number) {
  const k = `${color}:${opacity}`;
  let m = beamCache.get(k);
  if (!m) {
    // Fog off on purpose: a for-sale beacon is a navigation aid, it should
    // read from across the zone.
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    beamCache.set(k, m);
  }
  return m;
}

type V3 = [number, number, number];

function Part({
  geometry = BOX,
  material,
  position,
  scale,
  rotation,
  shadow = true,
}: {
  geometry?: THREE.BufferGeometry;
  material: THREE.Material;
  position: V3;
  scale: V3;
  rotation?: V3;
  shadow?: boolean;
}) {
  return (
    <mesh
      geometry={geometry}
      material={material}
      position={position}
      scale={scale}
      rotation={rotation}
      castShadow={shadow}
      receiveShadow={shadow}
    />
  );
}

function BuildingShape({ archetype, trim }: { archetype: BuildingArchetype; trim: THREE.Material }) {
  switch (archetype) {
    case "tower":
      return (
        <>
          <Part material={WALL} position={[0, 7, 0]} scale={[7, 14, 7]} />
          <Part material={GLASS} position={[0, 7.5, -3.55]} scale={[4, 10, 0.15]} shadow={false} />
          {[4, 9, 13.8].map((y) => (
            <Part key={y} material={trim} position={[0, y, 0]} scale={[7.25, 0.35, 7.25]} shadow={false} />
          ))}
          <Part material={WALL_DARK} position={[0, 18, 0]} scale={[4.6, 8, 4.6]} />
          <Part geometry={CYLINDER} material={METAL} position={[0, 25.5, 0]} scale={[0.15, 7, 0.15]} />
          <Part geometry={MARKER} material={trim} position={[0, 29.2, 0]} scale={[0.5, 0.5, 0.5]} shadow={false} />
        </>
      );
    case "dome":
      return (
        <>
          <Part geometry={CYLINDER} material={WALL_DARK} position={[0, 0.6, 0]} scale={[7.5, 1.2, 7.5]} />
          <Part geometry={CYLINDER} material={trim} position={[0, 1.3, 0]} scale={[7.15, 0.25, 7.15]} shadow={false} />
          <Part geometry={DOME} material={DOME_GLASS} position={[0, 1.2, 0]} scale={[7, 7, 7]} shadow={false} />
          <Part material={WALL} position={[0, 1.4, -7.3]} scale={[2.6, 2.8, 2.4]} />
          <Part material={trim} position={[0, 1.2, -8.55]} scale={[1.4, 2, 0.1]} shadow={false} />
        </>
      );
    case "hangar":
      return (
        <>
          <Part material={WALL} position={[0, 2.5, 0]} scale={[12, 5, 20]} />
          {/* A squashed cylinder half-buried in the body reads as an arched roof. */}
          <Part
            geometry={CYLINDER}
            material={ROOF}
            position={[0, 5, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[6, 20, 2.7]}
          />
          <Part material={WALL_DARK} position={[0, 2.3, -10.05]} scale={[8, 4.4, 0.2]} />
          <Part material={trim} position={[0, 4.65, -10.12]} scale={[8.4, 0.3, 0.2]} shadow={false} />
        </>
      );
    case "block":
      return (
        <>
          <Part material={WALL} position={[0, 3, 0]} scale={[11, 6, 9]} />
          <Part material={GLASS} position={[0, 4, 0]} scale={[11.06, 1.2, 9.06]} shadow={false} />
          <Part material={ROOF} position={[0, 6.25, 0]} scale={[11.4, 0.5, 9.4]} />
          <Part material={METAL} position={[2.5, 7.25, 1.5]} scale={[3, 1.5, 2.5]} />
          <Part material={trim} position={[0, 0.35, 0]} scale={[11.3, 0.2, 9.3]} shadow={false} />
          <Part material={trim} position={[0, 1.4, -4.56]} scale={[1.8, 2.6, 0.1]} shadow={false} />
        </>
      );
    case "venue":
      return (
        <>
          <Part material={WALL_DARK} position={[0, 2.25, 0]} scale={[9, 4.5, 8]} />
          <Part material={trim} position={[0, 3.3, -4.9]} scale={[9.4, 0.22, 2.4]} rotation={[0.28, 0, 0]} shadow={false} />
          <Part material={trim} position={[0, 5.4, -4.2]} scale={[5, 1.2, 0.3]} shadow={false} />
          <Part material={GLASS} position={[0, 1.3, -4.06]} scale={[2.2, 2.6, 0.12]} shadow={false} />
          <Part material={ROOF} position={[0, 4.65, 0]} scale={[9.3, 0.3, 8.3]} />
        </>
      );
    case "industrial":
      return (
        <>
          <Part material={WALL_DARK} position={[-3, 2.5, 1]} scale={[8, 5, 7]} />
          <Part geometry={CYLINDER} material={METAL} position={[3.5, 3, -2]} scale={[2.2, 6, 2.2]} />
          <Part geometry={CYLINDER} material={METAL} position={[4, 2.5, 3]} scale={[1.8, 5, 1.8]} />
          <Part geometry={CYLINDER} material={trim} position={[3.5, 4.5, -2]} scale={[2.28, 0.25, 2.28]} shadow={false} />
          <Part geometry={CYLINDER} material={ROOF} position={[-5, 5, 3]} scale={[0.6, 10, 0.6]} />
          <Part geometry={CYLINDER} material={trim} position={[-5, 10, 3]} scale={[0.72, 0.4, 0.72]} shadow={false} />
        </>
      );
    case "rig":
      return (
        <>
          <Part material={METAL} position={[0, 0.3, 0]} scale={[8, 0.6, 8]} />
          <mesh geometry={DERRICK} material={DERRICK_FRAME} position={[0, 6.6, 0]} rotation={[0, Math.PI / 4, 0]} scale={[4.2, 12, 4.2]} />
          <Part geometry={CYLINDER} material={METAL} position={[0, 4, 0]} scale={[0.35, 8, 0.35]} />
          <Part material={trim} position={[0, 12.4, 0]} scale={[1.2, 0.8, 1.2]} shadow={false} />
          <Part material={WALL} position={[2.6, 1.6, -2.6]} scale={[2.5, 2, 2.5]} />
        </>
      );
    case "field":
      return (
        <>
          <Part material={FIELD_SOIL} position={[0, 0.15, 0]} scale={[16, 0.3, 12]} />
          {[-4, -2, 0, 2, 4].map((z) => (
            <Part key={z} material={FIELD_CROP} position={[-0.5, 0.45, z]} scale={[14, 0.4, 0.7]} shadow={false} />
          ))}
          <Part material={WALL} position={[6.4, 1.25, 4.4]} scale={[3, 2.5, 3]} />
          <Part material={trim} position={[0, 0.32, -6.05]} scale={[16.2, 0.12, 0.12]} shadow={false} />
        </>
      );
    case "outpost":
      return (
        <>
          <Part material={WALL} position={[0, 1.6, 0]} scale={[5, 3.2, 5]} />
          <Part material={ROOF} position={[0, 3.4, 0]} scale={[5.4, 0.4, 5.4]} />
          <Part geometry={CYLINDER} material={METAL} position={[1.5, 4.3, 1]} scale={[0.12, 1.4, 0.12]} />
          <Part geometry={DISH} material={METAL} position={[1.5, 5.1, 1]} rotation={[-2.4, 0.4, 0]} scale={[1.6, 0.7, 1.6]} />
          <Part material={trim} position={[0, 1, -2.56]} scale={[1.2, 2, 0.1]} shadow={false} />
        </>
      );
  }
}

/** A building's sunk foundation, so slopes never show a gap under it. */
function Plinth({ archetype }: { archetype: BuildingArchetype }) {
  const size: Record<BuildingArchetype, [number, number]> = {
    tower: [8, 8],
    dome: [16, 16],
    hangar: [13, 21],
    block: [12, 10],
    venue: [10, 10],
    industrial: [15, 12],
    rig: [9, 9],
    field: [17, 13],
    outpost: [6, 6],
  };
  const [w, d] = size[archetype];
  return <Part material={PLINTH} position={[0, -1.4, 0]} scale={[w, 3, d]} />;
}

interface Placed {
  property: WorldProperty;
  archetype: BuildingArchetype;
  trimColor: string;
  y: number;
}

export function Buildings({ properties }: { properties: WorldProperty[] }) {
  const markers = useRef<Array<THREE.Mesh | null>>([]);

  const placed = useMemo<Placed[]>(
    () =>
      properties.map((property) => ({
        property,
        archetype: archetypeFor(property.type),
        trimColor: ZONE_ACCENT[property.zone as ZoneName] ?? FALLBACK_ACCENT,
        y: heightAt(property.plotX, property.plotZ),
      })),
    [properties],
  );

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    markers.current.forEach((m, i) => {
      if (!m) return;
      m.rotation.y = t * 1.2 + i;
      m.position.y = MARKER_HEIGHT[placed[i]?.archetype ?? "block"] + Math.sin(t * 2 + i) * 0.35;
    });
  });

  return (
    <>
      {placed.map(({ property, archetype, trimColor, y }, i) => {
        const trim = accent(trimColor);
        const markerColor =
          property.status === "for_sale" ? "#ffcf4a" : property.status === "sold" ? trimColor : "#8b90a0";
        return (
          <group
            key={property.id}
            position={[property.plotX, y, property.plotZ]}
            rotation={[0, property.plotRotation, 0]}
            userData={{ propertyId: property.id }}
          >
            <Plinth archetype={archetype} />
            <BuildingShape archetype={archetype} trim={trim} />

            {/* Status: a for-sale beacon you can navigate by, a marker in the
                zone's colour once owned, a dim one while art isn't ready. */}
            {property.status !== "sold" && (
              <mesh
                geometry={BEAM}
                material={beamMaterial(markerColor, property.status === "for_sale" ? 0.22 : 0.08)}
                position={[0, 30, 0]}
                scale={[0.22, 60, 0.22]}
              />
            )}
            <mesh
              ref={(el) => {
                markers.current[i] = el;
              }}
              geometry={MARKER}
              material={accent(markerColor)}
              position={[0, MARKER_HEIGHT[archetype], 0]}
              scale={property.status === "for_sale" ? [0.9, 1.3, 0.9] : [0.6, 0.85, 0.6]}
            />
          </group>
        );
      })}
    </>
  );
}
