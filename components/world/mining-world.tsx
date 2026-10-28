"use client";

/**
 * J3 - the first real client: connects to the actual live Colyseus server
 * (server/), not a prototype. Deliberately ugly (boxes, no art) - the point
 * is proving the real multiplayer + dig loop actually works end to end, not
 * how it looks. Movement and the chunk/dig flow mirror exactly what
 * server/src/rooms/MiningRoom.ts's own tests already exercise against a
 * fake test client - this is the same thing, with a real browser and a
 * real renderer.
 *
 * My own box moves optimistically (the local keypress is applied to the
 * render immediately, then sent to the server) - other players' boxes are
 * driven purely by server state, so a second tab/window is what actually
 * proves the multiplayer sync is real, not just the local movement.
 */
import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Client } from "@colyseus/sdk";
import { createRoomContext } from "@colyseus/react";
import {
  CHUNK_SIZE,
  MiningRoomState,
  MAX_SPEED_MPS,
  WORLD_SIZE,
  ZONE_GROUND_COLOR,
  digDurationSeconds,
  heightAt,
  inWorldBounds,
  toChunk,
} from "@chimp-arena/shared";
import type { ChunkDeposit, DigResultMessage, GeneratedChunk } from "@chimp-arena/shared";

type State = InstanceType<typeof MiningRoomState>;

const { RoomProvider, useRoom, useRoomState, useRoomMessage } = createRoomContext<State>();

const COLYSEUS_URL = process.env.NEXT_PUBLIC_COLYSEUS_URL || "ws://localhost:2567";

const DEPOSIT_COLOR: Record<string, string> = {
  gold: "#facc15",
  diamond: "#67e8f9",
  ruby: "#fb7185",
};

const PlayerBox = forwardRef<THREE.Mesh, { x: number; z: number; color: string }>(function PlayerBox(
  { x, z, color },
  ref,
) {
  return (
    <mesh ref={ref} position={[x, heightAt(x, z) + 0.5, z]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={color} />
      {/* A small nose so a plain box reads as facing a direction at all. */}
      <mesh position={[0, 0, -0.6]}>
        <boxGeometry args={[0.2, 0.2, 0.3]} />
        <meshStandardMaterial color="#111" />
      </mesh>
    </mesh>
  );
});

/** deposit.x/z are chunk-local (see shared/generateChunk.ts) - converted to
 *  world coordinates here, which is also what heightAt needs to put the
 *  marker on the actual terrain surface rather than floating at a fixed
 *  height regardless of the ground beneath it. */
function DepositMarker({
  deposit,
  chunkCx,
  chunkCy,
  onDig,
}: {
  deposit: ChunkDeposit;
  chunkCx: number;
  chunkCy: number;
  onDig: () => void;
}) {
  const color = DEPOSIT_COLOR[deposit.kind] ?? "#aaaaaa";
  const worldX = chunkCx * CHUNK_SIZE + deposit.x;
  const worldZ = chunkCy * CHUNK_SIZE + deposit.z;
  return (
    <mesh position={[worldX, heightAt(worldX, worldZ) + 0.3, worldZ]} onClick={onDig}>
      <sphereGeometry args={[0.4, 12, 12]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
    </mesh>
  );
}

/** A displaced-vertex ground mesh for the chunk the player is standing in -
 *  matches the one-chunk-at-a-time loading already established, now with
 *  real shape instead of a flat plane. Rebuilt only when the chunk changes
 *  (not every frame) - heightAt is called per-vertex at chunk-load time,
 *  not during render. */
function Terrain({ chunk }: { chunk: GeneratedChunk | null }) {
  const geometry = useMemo(() => {
    const segments = 48;
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);
    const baseX = (chunk?.cx ?? 0) * CHUNK_SIZE + CHUNK_SIZE / 2;
    const baseZ = (chunk?.cy ?? 0) * CHUNK_SIZE + CHUNK_SIZE / 2;
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const worldX = baseX + pos.getX(i);
      const worldZ = baseZ + pos.getZ(i);
      pos.setY(i, heightAt(worldX, worldZ));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }, [chunk?.cx, chunk?.cy]);

  const baseX = (chunk?.cx ?? 0) * CHUNK_SIZE + CHUNK_SIZE / 2;
  const baseZ = (chunk?.cy ?? 0) * CHUNK_SIZE + CHUNK_SIZE / 2;

  return (
    <mesh geometry={geometry} position={[baseX, 0, baseZ]}>
      <meshStandardMaterial color={chunk ? ZONE_GROUND_COLOR[chunk.zone] : "#2a2a3a"} />
    </mesh>
  );
}

/** Behind-and-above the player, orbiting with yaw, tilting with pitch - a
 *  simplified third-person rig (camera position follows yaw only; pitch
 *  tilts where it looks, not where it sits). Not true orbital math, but
 *  close enough to read as a real over-the-shoulder camera, not the fixed
 *  top-down view this replaced. */
const CAM_DISTANCE = 7;
const CAM_HEIGHT = 3.2;
const LOOK_HEIGHT = 1.2;
const PITCH_MIN = -0.9; // looking down
const PITCH_MAX = 0.6; // looking up
const MOUSE_SENSITIVITY = 0.0025;

function Scene({
  onLog,
  onLockChange,
  onZoneChange,
}: {
  onLog: (line: string) => void;
  onLockChange: (locked: boolean) => void;
  onZoneChange: (zone: string) => void;
}) {
  const { room } = useRoom();
  const players = useRoomState((s) => s.players);
  const [chunk, setChunk] = useState<GeneratedChunk | null>(null);
  const { camera, gl } = useThree();

  // Matches the server's own spawn position (MiningRoom.ts's onJoin) -
  // world centre, not (0,0), so every zone starts a short walk away.
  const myPosRef = useRef({ x: WORLD_SIZE / 2, z: WORLD_SIZE / 2 });
  const keysRef = useRef<Set<string>>(new Set());
  const extractedRef = useRef(new Map<string, number>());
  const lastChunkKeyRef = useRef<string | null>(null);
  const yawRef = useRef(0);
  const pitchRef = useRef(-0.15);
  const myBoxRef = useRef<THREE.Mesh>(null);

  useRoomMessage("chunk", (c: GeneratedChunk) => {
    setChunk(c);
    onZoneChange(c.zone);
  });
  useRoomMessage("dig_result", (result: DigResultMessage) => {
    extractedRef.current.set(result.depositId, result.extractedTotal);
    onLog(`+${result.amount} ${result.kind} (extracted so far: ${result.extractedTotal})`);
  });

  useEffect(() => {
    if (!room) return;
    const { cx, cy } = toChunk(myPosRef.current.x, myPosRef.current.z);
    room.send("request_chunk", { cx, cy });
    lastChunkKeyRef.current = `${cx}_${cy}`;
  }, [room]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keysRef.current.add(e.key.toLowerCase());
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Click-to-lock mouse-look, Call of Duty style - WASD moves relative to
  // where you're facing (yawRef), not fixed world axes.
  useEffect(() => {
    const canvasEl = gl.domElement;

    function requestLock() {
      canvasEl.requestPointerLock();
    }
    function onMouseMove(e: MouseEvent) {
      if (document.pointerLockElement !== canvasEl) return;
      yawRef.current -= e.movementX * MOUSE_SENSITIVITY;
      pitchRef.current = Math.max(PITCH_MIN, Math.min(PITCH_MAX, pitchRef.current - e.movementY * MOUSE_SENSITIVITY));
    }
    function onLockChangeEvent() {
      onLockChange(document.pointerLockElement === canvasEl);
    }

    canvasEl.addEventListener("click", requestLock);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("pointerlockchange", onLockChangeEvent);
    return () => {
      canvasEl.removeEventListener("click", requestLock);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("pointerlockchange", onLockChangeEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl]);

  useFrame((_, delta) => {
    if (!room) return;

    const yaw = yawRef.current;
    // Derived from the SAME rotation applied to the player mesh below, so
    // "which way I'm facing" and "which way is forward" can never disagree.
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, yaw, 0));
    const right = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, yaw, 0));

    const keys = keysRef.current;
    let moveX = 0;
    let moveZ = 0;
    if (keys.has("w") || keys.has("arrowup")) {
      moveX += forward.x;
      moveZ += forward.z;
    }
    if (keys.has("s") || keys.has("arrowdown")) {
      moveX -= forward.x;
      moveZ -= forward.z;
    }
    if (keys.has("d") || keys.has("arrowright")) {
      moveX += right.x;
      moveZ += right.z;
    }
    if (keys.has("a") || keys.has("arrowleft")) {
      moveX -= right.x;
      moveZ -= right.z;
    }

    if (moveX !== 0 || moveZ !== 0) {
      const len = Math.hypot(moveX, moveZ);
      const speed = MAX_SPEED_MPS * delta;
      const nx = myPosRef.current.x + (moveX / len) * speed;
      const nz = myPosRef.current.z + (moveZ / len) * speed;
      if (inWorldBounds(nx, nz)) {
        myPosRef.current = { x: nx, z: nz };
        room.send("move", { x: nx, z: nz });
      }
    }

    // Camera: fixed behind-and-above offset derived from yaw, looking at a
    // point near the player that pitch tilts up/down - both relative to the
    // real terrain height under the player, not a fixed world Y, so the
    // camera rises and falls with the ground instead of clipping into hills.
    const { x: px, z: pz } = myPosRef.current;
    const groundY = heightAt(px, pz);
    camera.position.set(px - forward.x * CAM_DISTANCE, groundY + CAM_HEIGHT, pz - forward.z * CAM_DISTANCE);
    const pitchLift = Math.tan(pitchRef.current) * CAM_DISTANCE;
    camera.lookAt(px, groundY + LOOK_HEIGHT + pitchLift, pz);

    // Imperative, not a declarative prop - this needs to track the mouse
    // every frame, not just whenever a server state patch re-renders.
    if (myBoxRef.current) {
      myBoxRef.current.position.set(px, groundY + 0.5, pz);
      myBoxRef.current.rotation.y = yaw;
    }

    const { cx, cy } = toChunk(px, pz);
    const key = `${cx}_${cy}`;
    if (key !== lastChunkKeyRef.current) {
      lastChunkKeyRef.current = key;
      room.send("request_chunk", { cx, cy });
    }
  });

  function handleDig(deposit: ChunkDeposit) {
    if (!room) return;
    room.send("dig_start", { depositId: deposit.id });
    const extracted = extractedRef.current.get(deposit.id) ?? 0;
    const waitMs = digDurationSeconds(deposit.kind, extracted) * 1000;
    onLog(`digging ${deposit.kind}... (${(waitMs / 1000).toFixed(1)}s)`);
    setTimeout(() => room.send("dig_claim", { depositId: deposit.id }), waitMs + 50);
  }

  const playerEntries = players ? Object.entries(players) : [];

  return (
    <>
      <ambientLight intensity={0.6} />
      <directionalLight position={[20, 30, 10]} intensity={1} />
      {/* Ground only covers the chunk you're standing in (matches the
          one-chunk-at-a-time loading already established in B3/B5's
          design) - real hills now (shared/chunks.ts's heightAt), recolored
          per the chunk's zone. */}
      <Terrain chunk={chunk} />
      {playerEntries.map(([sessionId, p]) =>
        sessionId === room?.sessionId ? (
          // Mine: position/rotation driven imperatively every frame above,
          // not from these (possibly stale-by-a-render) props.
          <PlayerBox key={sessionId} ref={myBoxRef} x={p.x} z={p.z} color="#4ade80" />
        ) : (
          <PlayerBox key={sessionId} x={p.x} z={p.z} color="#60a5fa" />
        ),
      )}
      {chunk?.deposits.map((d) => (
        <DepositMarker key={d.id} deposit={d} chunkCx={chunk.cx} chunkCy={chunk.cy} onDig={() => handleDig(d)} />
      ))}
    </>
  );
}

function WorldCanvas() {
  const { room, error, isConnecting } = useRoom();
  const [log, setLog] = useState<string[]>([]);
  const [locked, setLocked] = useState(false);
  const [zone, setZone] = useState<string | null>(null);

  function pushLog(line: string) {
    setLog((prev) => [line, ...prev].slice(0, 6));
  }

  if (error) {
    return (
      <div className="p-6 text-sm text-bad">
        Couldn&apos;t connect to the world server ({COLYSEUS_URL}): {error.message}
        <br />
        Is <code>npm run server:dev</code> running?
      </div>
    );
  }
  if (isConnecting || !room) {
    return <div className="p-6 text-sm text-muted">Connecting to the mining world...</div>;
  }

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-black">
      <Canvas
        camera={{ position: [0, 18, 18], fov: 55 }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
      >
        <Scene onLog={pushLog} onLockChange={setLocked} onZoneChange={setZone} />
      </Canvas>
      {!locked && (
        // pointer-events-none: a click here must reach the canvas underneath
        // (that's what's actually listening for the click-to-lock), not be
        // swallowed by this overlay.
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 text-lg font-semibold text-white">
          Click to look around
        </div>
      )}
      {zone && (
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1">
          <div className="rounded-lg bg-black/60 px-3 py-2 text-sm font-semibold text-white">{zone}</div>
          <a
            href={`/market?zone=${encodeURIComponent(zone)}`}
            target="_blank"
            rel="noreferrer"
            className="pointer-events-auto rounded-lg bg-accent/90 px-3 py-1.5 text-xs font-semibold text-black hover:bg-accent"
          >
            View {zone} properties ↗
          </a>
        </div>
      )}
      <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/60 p-3 text-xs text-white">
        <div className="mb-1 font-semibold">
          WASD / arrows to move (relative to where you&apos;re looking). Mouse to look around. Click a glowing node
          to dig.
        </div>
        {log.map((line, i) => (
          <div key={i} className="opacity-80">
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}

export function MiningWorld() {
  const client = useMemo(() => new Client(COLYSEUS_URL), []);
  // Explicit <State> pins the simplest joinOrCreate overload - without it,
  // TS tries the ServerRoomLike-typed overload first and fails, since our
  // state (just a schema instance) doesn't look like a full room definition.
  return (
    <RoomProvider connect={() => client.joinOrCreate<State>("mining", {}, MiningRoomState)}>
      <WorldCanvas />
    </RoomProvider>
  );
}
