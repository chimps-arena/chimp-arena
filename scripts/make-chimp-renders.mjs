// Cut-out pictures of the game's 3D characters, for the site.
//
//   node scripts/make-chimp-renders.mjs              every character
//   node scripts/make-chimp-renders.mjs rare-aria    only the ones named
//   node scripts/make-chimp-renders.mjs rare-deezy-chimp --detail "<folder>"
//       for a remade character (below): the folder that holds its fuller copy,
//       <folder>/<id>/web/<id>-site.glb, which scripts/meshy-character-build.mjs writes
//
// "Meet the Astrochimpz" on the homepage shows the same models players use in
// Astroworld. A live 3D view is heavy, so a picture taken of the model stands
// in until it has loaded. This poses each model, lights it the way the site's live viewer
// does (components/home/chimp-stage.tsx: keep the two in step) and writes a
// see-through WebP:
//
//   public/chimps/<id>.webp          whole figure, 720 x 1080, feet on one line
//   public/chimps/hero/<id>.webp     six of them bigger, each with its own pose: the
//                                    share picture is built from these (scripts/make-share-art.mjs)
//   components/home/chimp-renders.json   who has a picture and a model
//
// The pictures are drawn from the art team's own files when those are on this
// PC (scripts/character-models.manifest.json says where): they carry 2048 px
// textures, four times the detail of the game's web-sized copies, and a
// picture drawn from the game copy comes out soft. Without them the game copy
// is drawn and the script says so.
//
// A character remade from the art team's reference picture is different
// (scripts/meshy-character-art.mjs marks its material "painted"). The art
// team's old file is no longer its body, so its picture comes from the remake's
// fuller copy (--detail) or, without that, from the game copy. And its colours
// already carry the picture's light and shade: lit again it washes out, so it
// is drawn in its own colours with only the rig's two rim lights on top.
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
const SOURCE = JSON.parse(readFileSync("scripts/character-models.manifest.json", "utf8"));
/** The art team's file for a character, as an address on the local server; null when it is not on this PC. */
const original = (id) => {
  const rel = SOURCE.models[id];
  return rel && existsSync(join(SOURCE.sourceDir, rel)) ? `/source/${rel.split("/").map(encodeURIComponent).join("/")}` : null;
};
const args = process.argv.slice(2);
const detailAt = args.indexOf("--detail");
/** The folder that holds the remakes' fuller copies (see the top), when one was named. */
const DETAIL = detailAt < 0 ? null : resolve(args.splice(detailAt, 2)[1] ?? "");
/** Is this game file a remake? Its material says so, in the JSON at the front of the .glb. */
const remade = (file) => {
  const glb = readFileSync(`${MODELS}/${file}`);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));
  return (json.materials ?? []).some((m) => m.extras?.painted);
};

/** Standing easy, turned a little to the viewer's right. */
const STAND = { clip: "Regular_Jump", t: 0.03, yaw: 0.72 };
const SIZE = { w: 720, h: 1080 };

/**
 * The bigger cut-outs. `yaw` turns the figure: about 0.5 faces the camera,
 * more turns it to the viewer's right, less to the left (true for these two
 * clips; each clip of the team's rig faces its own way).
 *
 * The homepage hero no longer shows these: it shows the characters' NFT art
 * (scripts/make-hero-art.mjs). They stay for the share picture.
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
// what the page is busy with, for the error message if it ever stops answering
window.stage = "idle";
renderer.domElement.addEventListener("webglcontextlost", () => (window.lost = true));

// The light rig. The live viewer (chimp-stage.tsx) repeats these numbers.
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.62;
const add = (light, x, y, z) => { light.position.set(x, y, z); scene.add(light); return light; };
const sun = (color, power, x, y, z) => add(new THREE.DirectionalLight(color, power), x, y, z);
// A painted model keeps only the two rims; the rest are switched off for it.
const front = [
  sun(0xfff3e2, 2.5, 1.8, 3.2, 4.5),   // key: warm, above and in front
  sun(0xdfe4ff, 1.15, -2.4, 1.2, 4),   // fill: so dark fur and faces still read
  add(new THREE.HemisphereLight(0xcab8ff, 0x1a0d33, 0.55), 0, 1, 0),
];
sun(0x9b5cff, 5.2, -3.5, 2.4, -3);     // violet rim, viewer's left
sun(0xffc247, 3.4, 3.6, 1.7, -3.2);    // gold rim, viewer's right
/** How much of a painted model's colour the rim lights still catch. */
const PAINTED_BASE = 0.5;

const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
let shown = null;

window.shoot = async ({ url, clip, t, yaw, w, h, scale }) => {
  renderer.setSize(w * scale, h * scale, false);
  camera.aspect = w / h;
  if (shown) {
    // Let go of the last character's meshes and textures. The art team's files carry three
    // 2048 px textures each; left in graphics memory, a dozen of them stalled the browser.
    scene.remove(shown);
    shown.traverse((m) => {
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const material of [].concat(m.material)) {
        for (const value of Object.values(material)) {
          if (!value?.isTexture) continue;
          value.dispose();
          value.source?.data?.close?.();
        }
        material.dispose();
      }
    });
    shown = null;
  }
  window.stage = "loading " + url;
  const gltf = await loader.loadAsync(url);
  window.stage = "posing " + url;
  const root = (shown = gltf.scene);
  let painted = false;
  root.traverse((m) => {
    if (!m.isMesh) return;
    m.frustumCulled = false;
    for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap"]) if (m.material[key]) m.material[key].anisotropy = 16;
    if (!m.material.userData.painted || !m.material.map) return;
    painted = true;
    m.material.emissiveMap = m.material.map; // its own colours, exactly
    m.material.emissive.set(0xffffff);
    m.material.color.setScalar(PAINTED_BASE);
    m.material.toneMapped = false;
  });
  for (const light of front) light.visible = !painted;
  scene.environmentIntensity = painted ? 0 : 0.62;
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
  window.stage = "drawing " + url;
  renderer.render(scene, camera);
  window.stage = "waiting for the next frame after " + url;
  // A frame later, then once more. Never wait on a frame alone: Windows counts a headless window
  // as covered after 20 to 40 seconds, the page turns "hidden" and frames stop coming at all.
  await new Promise((r) => (requestAnimationFrame(r), setTimeout(r, 250)));
  window.stage = "drawing again " + url;
  renderer.render(scene, camera);
  window.stage = "copying the picture out of " + url;
  const png = renderer.domElement.toDataURL("image/png");
  window.stage = "idle";
  return { clips: gltf.animations.map((a) => a.name), painted, png };
};
window.ready = true;
</script>`;

/* ---------- a local server: the page, three.js, the models ---------- */
const ROOTS = { "/three/": resolve("node_modules/three"), "/models/": resolve("public/models"), "/source/": resolve(SOURCE.sourceDir), ...(DETAIL ? { "/detail/": DETAIL } : {}) };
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
/** Keep the page running although nobody can see its window (see the note on frames in the page above). */
const AWAKE = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"];
const chrome = spawn(
  CHROME,
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), `chimp-renders-${PORT}`)}`, "--window-size=1200,1200", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--no-first-run", ...AWAKE, "about:blank"],
  { stdio: "ignore" },
);
process.on("exit", () => chrome.kill()); // also when the script stops on an error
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
  new Promise((done, fail) => {
    const n = ++seq;
    // one picture takes a few seconds; a page that is stuck never answers, so stop instead of waiting for ever
    const late = setTimeout(() => fail(new Error("The browser stopped answering.")), 60_000);
    waiting.set(n, (msg) => (clearTimeout(late), done(msg)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const run = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }).catch(async (e) => {
    const probe = "window.stage + \"; the page is \" + document.visibilityState + (window.lost ? \"; graphics context lost\" : \"\")";
    const where = await send("Runtime.evaluate", { expression: probe, returnByValue: true }).then((x) => x.result?.result?.value, () => "no answer at all");
    throw new Error(`${e.message} It was: ${where}`);
  });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "page error");
  return r.result?.result?.value;
};
await send("Page.enable");
await send("Page.navigate", { url: ORIGIN });
for (let i = 0; i < 100 && !(await run("window.ready === true")); i++) await sleep(150);

/* ---------- the pictures ---------- */
const index = JSON.parse(readFileSync(`${MODELS}/index.json`, "utf8"));
const only = args;
const ids = Object.keys(index).filter((id) => only.length === 0 || only.includes(id));
mkdirSync(`${OUT}/hero`, { recursive: true });

/** Characters drawn from the game copy this run, because the art team's file was not found. */
const soft = new Set();
/** Remade characters drawn from the game copy this run, because no fuller copy was named or found. */
const softRemakes = new Set();
/** Remade characters drawn as painted this run. */
const paintedOnes = new Set();
/** The fullest file there is of a character, as an address on the local server; null means the game copy. */
function fullest(id) {
  if (!remade(index[id].file)) return original(id) ?? (soft.add(id), null);
  const copy = `${id}/web/${id}-site.glb`;
  return DETAIL && existsSync(join(DETAIL, copy)) ? `/detail/${copy}` : (softRemakes.add(id), null);
}
/** The character, drawn at twice the size asked for: scaled down afterwards it has cleaner edges than the browser's own smoothing gives. */
async function draw(id, pose, size) {
  const url = fullest(id);
  const shot = await run(`window.shoot(${JSON.stringify({ url: url ?? `/models/characters/${index[id].file}`, ...pose, ...size, scale: 2 })})`);
  if (!shot.clips.includes(pose.clip)) console.warn(`  ${id}: no "${pose.clip}" clip, used "${shot.clips[0]}"`);
  if (shot.painted) paintedOnes.add(id);
  return Buffer.from(shot.png.split(",")[1], "base64");
}
const save = (drawn, w, h, to, quality) => sharp(drawn).resize(w, h, { kernel: "lanczos3" }).webp({ quality, alphaQuality: 92, effort: 6 }).toFile(to);

let bytes = 0;
for (const id of ids) {
  const to = `${OUT}/${id}.webp`;
  await save(await draw(id, STAND, SIZE), SIZE.w, SIZE.h, to, 88);
  bytes += statSync(to).size;
  if (HERO[id]) await save(await draw(id, HERO[id], HERO_SIZE), HERO_SIZE.w, HERO_SIZE.h, `${OUT}/hero/${id}.webp`, 88);
  console.log(`${id}${HERO[id] ? "  + hero" : ""}${paintedOnes.has(id) ? "  (a remake, drawn as painted)" : ""}`);
}

// Everyone with a model on disk is listed, whether or not it was redrawn this run.
const list = {};
for (const [id, entry] of Object.entries(index)) {
  if (!existsSync(`${OUT}/${id}.webp`)) continue;
  // A remake carries all its detail in its picture, and the phone copy's 512 px picture blurs it in the
  // spotlight: a remake is listed without one, so phones show its game file there (about 1.2 MB, one at a time).
  const phoneCopy = entry.lite && !remade(entry.file);
  list[id] = { model: `/models/characters/${entry.file}`, ...(phoneCopy ? { lite: `/models/characters/${entry.lite}` } : {}) };
}
writeFileSync(LIST, JSON.stringify(list, null, 2) + "\n");
console.log(`${ids.length} pictures, ${(bytes / 1024 / ids.length).toFixed(0)} KB each on average; ${Object.keys(list).length} listed in ${LIST}`);
if (softRemakes.size) console.warn(`SOFT: ${softRemakes.size} remade and drawn from the game copy; name the folder of their fuller copies with --detail: ${[...softRemakes].join(", ")}`);
if (soft.size) console.warn(`SOFT: ${soft.size} drawn from the game copy because the art team's file is not under ${SOURCE.sourceDir}: ${[...soft].join(", ")}`);

ws.close();
chrome.kill();
server.close();
process.exit(0);
