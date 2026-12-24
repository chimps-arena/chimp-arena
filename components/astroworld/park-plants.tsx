"use client";

import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import { leanTextures, modelFile } from "./texture-budget";
import * as THREE from "three";

export type PlantId = "park-tree" | "park-tree-tall" | "park-shrub";
const plantUrl = (id: PlantId) => `/models/env/${id}.glb`;

/**
 * A generated plant scaled to `height` metres, its base on y=0 and its trunk centred.
 * Clones share geometry and textures, so repeating a plant costs draw calls, not memory.
 */
export function PlantModel({ id, height, yaw = 0, lean = 0 }: { id: PlantId; height: number; yaw?: number; lean?: number }) {
  const { scene } = useGLTF(modelFile(plantUrl(id)), false, true, leanTextures);
  const model = useMemo(() => {
    const inner = scene.clone(true);
    inner.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
    });
    const box = new THREE.Box3().setFromObject(inner);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    inner.position.set(-center.x, -box.min.y, -center.z);
    const outer = new THREE.Group();
    outer.add(inner);
    outer.scale.setScalar(height / Math.max(size.y, 1e-6));
    return outer;
  }, [scene, height]);
  return <group rotation={[lean, yaw, 0]}><primitive object={model} /></group>;
}

export function preloadPlants(ids: PlantId[]) {
  ids.forEach((id) => useGLTF.preload(modelFile(plantUrl(id)), false, true, leanTextures));
}
