"use client";

/**
 * One Astrochimp's game model, live: it stands on its mark, sways slowly from
 * side to side so its shape reads, and turns when dragged. For the roster's
 * spotlight. The roster loads this file only
 * when the spotlight is on screen, so three.js stays off the first load.
 *
 * It is framed and lit exactly like the pictures from
 * scripts/make-chimp-renders.mjs (keep the numbers in step), so the picture
 * shown while the model downloads hands over to the model without a jump.
 *
 * A model painted from the art team's picture (its material is marked
 * "painted" by scripts/meshy-character-art.mjs) already carries that
 * picture's light and shade: it is shown in its own colours, with only the
 * two rim lights on top, the same way the picture script draws it.
 */

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const FOV = 22;
/** The pictures are 2:3; a wide figure is sized as if the view were too. */
const PICTURE_ASPECT = 2 / 3;
/**
 * The pose of the pictures: the first moment of this clip, facing the camera
 * at FRONT_YAW (each clip of the team's rig faces its own way). The game's
 * idle clip is not used here: in it the character turns right round to look
 * behind, and a showcase should not show its back half the time.
 */
const POSE = { clip: "Regular_Jump", at: 0.03 };
const FRONT_YAW = 0.5;
/** The sway: this far to each side, this fast. It starts where the picture was taken (yaw 0.72). */
const SWAY = 0.5;
const SWAY_SPEED = 0.55;
const SWAY_START = Math.asin((0.72 - FRONT_YAW) / SWAY);
const RADIANS_PER_PIXEL = 0.011;
/** How far in front of the figure's middle the view is measured: about where its chest is in the pictures. */
const FRONT = 0.3;
/** The room reflection every lit model gets; a painted one gets none. */
const ROOM = 0.62;
/** How much of a painted model's colour the rim lights still catch. */
const PAINTED_BASE = 0.5;

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

/** The same light rig as the pictures (their soft room reflection is set up in onCreated below). A painted model keeps only the two rims. */
function Lights({ painted }: { painted: boolean }) {
  // Before each frame is drawn, so the room reflection goes and comes with the lights.
  useFrame(({ scene }) => {
    const room = painted ? 0 : ROOM;
    if (scene.environmentIntensity !== room) scene.environmentIntensity = room;
  });
  return (
    <>
      <directionalLight visible={!painted} color="#fff3e2" intensity={2.5} position={[1.8, 3.2, 4.5]} />
      <directionalLight visible={!painted} color="#dfe4ff" intensity={1.15} position={[-2.4, 1.2, 4]} />
      <directionalLight color="#9b5cff" intensity={5.2} position={[-3.5, 2.4, -3]} />
      <directionalLight color="#ffc247" intensity={3.4} position={[3.6, 1.7, -3.2]} />
      <hemisphereLight visible={!painted} args={["#cab8ff", "#1a0d33", 0.55]} />
    </>
  );
}

/** Puts a painted model in its own colours and says whether it was one. */
function paint(gltf: GLTF): boolean {
  let painted = false;
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (!m.userData.painted || !m.map) return;
    painted = true;
    m.emissiveMap = m.map;
    m.emissive.set(0xffffff);
    m.color.setScalar(PAINTED_BASE);
    m.toneMapped = false;
  });
  return painted;
}

function free(gltf: GLTF) {
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(m)) if ((value as THREE.Texture | null)?.isTexture) (value as THREE.Texture).dispose();
      m.dispose();
    }
  });
}

function Figure({
  url,
  turn,
  held,
  moving,
  onLook,
  onReady,
  onFail,
}: {
  url: string;
  /** Told, as the model arrives, whether it is a painted one: the lights change with it. */
  onLook: (painted: boolean) => void;
  /** Turned by the visitor, on top of the sway. */
  turn: React.RefObject<number>;
  /** The visitor has hold of it: the sway waits. */
  held: React.RefObject<boolean>;
  moving: boolean;
  onReady: () => void;
  onFail: () => void;
}) {
  const [gltf, setGltf] = useState<GLTF | null>(null);
  const spin = useRef<THREE.Group>(null);

  // Loaded by hand, not through a cache: someone paging through 45 characters
  // must not keep 45 sets of textures in graphics memory.
  useEffect(() => {
    let gone = false;
    let mine: GLTF | null = null;
    loader.loadAsync(url).then(
      (g) => {
        if (gone) return free(g);
        mine = g;
        onLook(paint(g)); // with the model, in one update: it is never drawn under the wrong lights
        setGltf(g);
      },
      () => {
        if (!gone) onFail();
      },
    );
    return () => {
      gone = true;
      if (mine) free(mine);
    };
    // onFail and onLook are the parent's setters; the model depends on the file alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // Posed once and left there; the life comes from the sway and a slow breath.
  useMemo(() => {
    if (!gltf) return;
    const root = gltf.scene;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // skinned bounds lag behind the animation
      const m = mesh.material as THREE.MeshStandardMaterial;
      for (const map of [m.map, m.normalMap, m.roughnessMap]) if (map) map.anisotropy = 8;
    });
    const clip = gltf.animations.find((a) => a.name === POSE.clip) ?? gltf.animations[0];
    if (!clip) return;
    const mix = new THREE.AnimationMixer(root);
    mix.clipAction(clip).play();
    mix.setTime(POSE.at * clip.duration);
  }, [gltf]);

  // Stand the figure on the picture's floor line, and the camera where the
  // picture's was. Done in the first frame the model is drawn, so it is never
  // seen unplaced.
  const placed = useRef<GLTF | null>(null);
  const clock = useRef(0);
  useFrame((state, dt) => {
    if (gltf && placed.current !== gltf) {
      placed.current = gltf;
      const root = gltf.scene;
      root.position.set(0, 0, 0);
      root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const count = mesh.geometry.getAttribute("position").count;
        // One vertex in four finds the same top, bottom and sides.
        for (let i = 0; i < count; i += 4) box.expandByPoint(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld));
      });
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      root.position.set(-centre.x, -box.min.y, -centre.z);
      // As wide as it can get while turning: the longer of its two ground sides.
      const reach = Math.max(size.x, size.z);
      const span = Math.max(size.y / 0.945, (reach * 0.92) / PICTURE_ASPECT);
      const eye = span / 2 - span * 0.025;
      const cam = state.camera as THREE.PerspectiveCamera;
      cam.fov = FOV;
      cam.position.set(0, eye, FRONT + span / 2 / Math.tan((FOV * Math.PI) / 360));
      cam.lookAt(0, eye, FRONT);
      cam.updateProjectionMatrix();
      onReady();
    }
    if (!spin.current) return;
    if (moving && !held.current) clock.current += Math.min(dt, 0.1);
    const sway = moving ? SWAY * Math.sin(SWAY_START + clock.current * SWAY_SPEED) : 0.72 - FRONT_YAW;
    spin.current.rotation.y = FRONT_YAW + sway + turn.current;
    // Chest up a touch and down again, from the floor.
    if (moving) spin.current.scale.y = 1 + 0.005 * Math.sin(state.clock.elapsedTime * 1.15);
  });

  return <group ref={spin}>{gltf && <primitive object={gltf.scene} />}</group>;
}

/** A lost graphics context or a broken file must leave the picture, not a blank box. */
class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function ChimpStage({
  url,
  name,
  onReady,
  onFail,
}: {
  url: string;
  name: string;
  /** The model is on screen: the picture underneath can go. */
  onReady: () => void;
  /** No 3D here (old phone, lost context, failed download): keep the picture. */
  onFail: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const turn = useRef(0);
  const drag = useRef<{ id: number; x: number; from: number } | null>(null);
  const held = useRef(false);
  const [onScreen, setOnScreen] = useState(true);
  const [still] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [painted, setPainted] = useState(false);

  // A new character starts facing the front.
  useEffect(() => {
    turn.current = 0;
  }, [url]);

  // Draw only while it can be seen.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { rootMargin: "80px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={wrap}
      role="img"
      tabIndex={0}
      aria-label={`${name}, 3D model. Drag or use the arrow keys to turn it.`}
      className="chimp-stage-live"
      onPointerDown={(e) => {
        drag.current = { id: e.pointerId, x: e.clientX, from: turn.current };
        held.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && d.id === e.pointerId) turn.current = d.from + (e.clientX - d.x) * RADIANS_PER_PIXEL;
      }}
      onPointerUp={() => {
        drag.current = null;
        held.current = false;
      }}
      onPointerCancel={() => {
        drag.current = null;
        held.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") turn.current -= 0.3;
        else if (e.key === "ArrowRight") turn.current += 0.3;
      }}
    >
      <Guard onFail={onFail}>
        <Canvas
          frameloop={onScreen ? "always" : "never"}
          dpr={[1, 2]}
          camera={{ fov: FOV, near: 0.1, far: 60, position: [0, 0.9, 9] }}
          gl={{ antialias: true, alpha: true, powerPreference: "default" }}
          onCreated={({ gl, scene }) => {
            gl.toneMappingExposure = 1.22;
            const pmrem = new THREE.PMREMGenerator(gl);
            const room = new RoomEnvironment();
            scene.environment = pmrem.fromScene(room, 0.04).texture;
            scene.environmentIntensity = ROOM;
            room.dispose();
            pmrem.dispose();
            gl.domElement.addEventListener("webglcontextlost", onFail, { once: true });
          }}
        >
          <Lights painted={painted} />
          {/* One canvas for every character: only the figure is swapped. */}
          <Figure key={url} url={url} turn={turn} held={held} moving={!still} onLook={setPainted} onReady={onReady} onFail={onFail} />
        </Canvas>
      </Guard>
    </div>
  );
}
