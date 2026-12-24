// Cut-out pictures of the game's 3D characters, for the site.
//
//   node scripts/make-chimp-renders.mjs              every character
//   node scripts/make-chimp-renders.mjs rare-aria    only the ones named
//
// The homepage and the roster show the same models players use in Astroworld.
// A live 3D view is heavy, so most places show a picture taken of the model
// instead. This poses each model, lights it the way the site's live viewer
// does (components/home/chimp-stage.tsx: keep the two in step) and writes a
// see-through WebP:
//
//   public/chimps/<id>.webp          whole figure, 720 x 1080, feet on one line
//   public/chimps/hero/<id>.webp     the homepage cast: bigger, each with its own pose
//   components/home/chimp-renders.json   who has a picture and a model
//
// Needs Chrome or Edge (set CHROME_PATH to choose one). Rerun it when a
// character model changes, after scripts/check-models.mjs.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";

const MODELS = "public/models/characters";
const OUT = "public/chimps";
const LIST = "components/home/chimp-renders.json";

/** Standing easy, turned a little to the viewer's right. */
const STAND = { clip: "Regular_Jump", t: 0.03, yaw: 0.72 };
const SIZE = { w: 720, h: 1080 };

/**
 * The homepage cast. `yaw` turns the figure: about 0.5 faces the camera, more
 * turns it to the viewer's right, less to the left (true for these two clips;
 * each clip of the team's rig faces its own way).
 */
const HERO_SIZE = { w: 960, h: 1440 };
const HERO = {
  "chimp-1of1-kill-boy-tommy": { clip: "Heavy_Hammer_Swing", t: 0.1, yaw: 0.56 },
  "rare-deezy-chimp": { clip: "Regular_Jump", t: 0.03, yaw: 0.92 },
  "std-alena-the-wrench": { clip: "Regular_Jump", t: 0.03, yaw: 0.08 },
  "chimp-1of1-cleopatra": { clip: "Regular_Jump", t: 0.03, yaw: 0.2 },
  "rare-rambo": { clip: "Heavy_Hammer_Swing", t: 0.1, yaw: 0.86 },
  "rare-aria": { clip: "Regular_Jump", t: 0.03, yaw: 0.15 },
};

const PAGE = /* html */ `<!doctype html>
<meta charset="utf-8" />
<style>html,body{margin:0;background:transparent}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// The light rig. The live viewer (chimp-stage.tsx) repeats these numbers.
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.62;
const add = (color, power, x, y, z) => { const l = new THREE.DirectionalLight(color, power); l.position.set(x, y, z); scene.add(l); };
add(0xfff3e2, 2.5, 1.8, 3.2, 4.5);   // key: warm, above and in front
add(0xdfe4ff, 1.15, -2.4, 1.2, 4);   // fill: so dark fur and faces still read
add(0x9b5cff, 5.2, -3.5, 2.4, -3);   // violet rim, viewer's left
add(0xffc247, 3.4, 3.6, 1.7, -3.2);  // gold rim, viewer's right
scene.add(new THREE.HemisphereLight(0xcab8ff, 0x1a0d33, 0.55));

const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
let shown = null;

window.shoot = async ({ url, clip, t, yaw, w, h, scale }) => {
  renderer.setSize(w * scale, h * scale, false);
  camera.aspect = w / h;
  if (shown) scene.remove(shown);
  const gltf = await loader.loadAsync(url);
  const root = (shown = gltf.scene);
  root.traverse((m) => {
    if (!m.isMesh) return;
    m.frustumCulled = false;
    for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap"]) if (m.material[key]) m.material[key].anisotropy = 16;
  });
  const pick = gltf.animations.find((a) => a.name === clip) ?? gltf.animations[0];
  if (pick) {
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(pick).play();
    mixer.setTime(t * pick.duration);
  }
  root.rotation.y = yaw;
  scene.add(root);
  root.updateMatrixWorld(true);

  // The figure as posed, vertex by vertex (the bind pose is a different size).
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.traverse((m) => {
    if (!m.isMesh) return;
    const count = m.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) box.expandByPoint(m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld));
  });
  const size = box.getSize(new THREE.Vector3());
  const mid = box.getCenter(new THREE.Vector3());

  // Feet 2.5% above the bottom edge in every picture, head 3% below the top;
  // a wide figure (a gown with a train) is made smaller until its sides fit.
  const half = Math.tan((camera.fov * Math.PI) / 360);
  const span = Math.max(size.y / 0.945, (size.x * 1.05) / camera.aspect);
  const floor = box.min.y - span * 0.025;
  const eye = floor + span / 2;
  const far = span / 2 / half;
  camera.position.set(mid.x, eye, box.max.z + far);
  camera.lookAt(mid.x, eye, box.max.z);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  await new Promise((r) => requestAnimationFrame(r));
  renderer.render(scene, camera);
  return { clips: gltf.animations.map((a) => a.name), tall: +(size.y / span).toFixed(3), png: renderer.domElement.toDataURL("image/png") };
};
window.ready = true;
</script>`;

/* ---------- a local server: the page, three.js, the models ---------- */
const ROOTS = { "/three/": resolve("node_modules/three"), "/models/": resolve("public/models") };
const TYPES = { ".js": "text/javascript", ".glb": "model/gltf-binary", ".wasm": "application/wasm", ".json": "application/json" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  for (const [prefix, root] of Object.entries(ROOTS)) {
    if (!path.startsWith(prefix)) continue;
    const file = join(root, normalize(path.slice(prefix.length)));
    if (!file.startsWith(root)) break;
    try {
      return void res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
    } catch {
      break;
    }
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

/* ---------- a headless browser, driven over the DevTools protocol ---------- */
const CHROME =
  process.env.CHROME_PATH ??
  ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
if (!CHROME) throw new Error("No Chrome or Edge found - set CHROME_PATH");
const PORT = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(
  CHROME,
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), `chimp-renders-${PORT}`)}`, "--window-size=1200,1200", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--no-first-run", "about:blank"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 60 && !target; i++) {
  await sleep(200);
  try {
    target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page");
  } catch {
    /* not up yet */
  }
}
if (!target) throw new Error("The browser didn't start");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((done) => {
    const n = ++seq;
    waiting.set(n, done);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const run = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "page error");
  return r.result?.result?.value;
};
await send("Page.enable");
await send("Page.navigate", { url: ORIGIN });
for (let i = 0; i < 100 && !(await run("window.ready === true")); i++) await sleep(150);

/* ---------- the pictures ---------- */
const index = JSON.parse(readFileSync(`${MODELS}/index.json`, "utf8"));
const only = process.argv.slice(2);
const ids = Object.keys(index).filter((id) => only.length === 0 || only.includes(id));
mkdirSync(`${OUT}/hero`, { recursive: true });

async function picture(id, pose, size, to) {
  // Drawn at twice the size and scaled down: cleaner edges than the browser's own smoothing.
  const shot = await run(`window.shoot(${JSON.stringify({ url: `/models/characters/${index[id].file}`, ...pose, ...size, scale: 2 })})`);
  if (!shot.clips.includes(pose.clip)) console.warn(`  ${id}: no "${pose.clip}" clip, used "${shot.clips[0]}"`);
  await sharp(Buffer.from(shot.png.split(",")[1], "base64"))
    .resize(size.w, size.h, { kernel: "lanczos3" })
    .webp({ quality: 88, alphaQuality: 92, effort: 6 })
    .toFile(to);
  return shot.tall;
}

let bytes = 0;
for (const id of ids) {
  const to = `${OUT}/${id}.webp`;
  await picture(id, STAND, SIZE, to);
  bytes += statSync(to).size;
  if (HERO[id]) await picture(id, HERO[id], HERO_SIZE, `${OUT}/hero/${id}.webp`);
  console.log(`${id}${HERO[id] ? "  + hero" : ""}`);
}

// Everyone with a model on disk is listed, whether or not it was redrawn this run.
const list = {};
for (const [id, entry] of Object.entries(index)) {
  if (!existsSync(`${OUT}/${id}.webp`)) continue;
  list[id] = { model: `/models/characters/${entry.file}`, ...(entry.lite ? { lite: `/models/characters/${entry.lite}` } : {}) };
}
writeFileSync(LIST, JSON.stringify(list, null, 2) + "\n");
console.log(`${ids.length} pictures, ${(bytes / 1024 / ids.length).toFixed(0)} KB each on average; ${Object.keys(list).length} listed in ${LIST}`);

ws.close();
chrome.kill();
server.close();
process.exit(0);
