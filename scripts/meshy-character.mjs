// Remakes one character's 3D body with the Meshy API from its A-pose reference picture.
//
//   node --env-file=.env.local scripts/meshy-character.mjs <id> --image "<A-pose picture>" [--check]
//     --image      the art team's "Base Image - A Pose.png" (front view, plain background)
//     --polys N    triangles after Meshy's remesh (default 100000; rigging takes at most 380000)
//     --geometry   standard | 2k | 4k   (default 2k: finer shapes, +5 credits)
//     --tex        2k | 4k | 8k         (default 4k: same price as 2k)
//     --variant x  a second try beside the first (its own folder: <id>-<x>)
//     --check      prints what would be sent and the balance; sends nothing, costs nothing
//
// What it costs: 30 credits (mesh + textures), +5 for 2k/4k geometry, +5 for 8k textures.
// What it leaves in MATERIALS/meshy-api/characters/<id>/:
//   model.glb        Meshy's textured model, as delivered
//   front|right|back|left.png   Meshy's own previews
//   state.json       the task id, so a re-run after a crash or a network drop picks the same
//                    task up instead of paying again. Delete it to start over.
// Meshy deletes API results after 3 days, so everything is downloaded at once.
//
// It only talks to Meshy and writes to that folder: nothing in the game changes.
// Needs MESHY_API_KEY in .env.local (never commit it).
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync, utimesSync } from "node:fs";
import { join, extname } from "node:path";
import { homedir } from "node:os";

const API = "https://api.meshy.ai/openapi";
const KEY = process.env.MESHY_API_KEY;
if (!KEY) throw new Error("MESHY_API_KEY missing: add it to .env.local and run with --env-file=.env.local");

const args = process.argv.slice(2);
const id = args[0];
const flag = (n, fallback) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : fallback;
};
const image = flag("--image");
const variant = flag("--variant", "");
const polys = Number(flag("--polys", "100000"));
const geometry = flag("--geometry", "2k");
const tex = flag("--tex", "4k");
const check = args.includes("--check");
if (!id || id.startsWith("--") || !image) throw new Error('usage: meshy-character.mjs <id> --image "<A-pose picture>" [--polys N] [--geometry standard|2k|4k] [--tex 2k|4k|8k] [--variant x] [--check]');
if (!(polys >= 100 && polys <= 300000)) throw new Error("--polys must be 100 to 300000");

const ROOT = join(process.env.MESHY_RAW_DIR ?? join(homedir(), "OneDrive", "Desktop", "MATERIALS", "meshy-api"), "characters");
const OUT = join(ROOT, variant ? `${id}-${variant}` : id);
mkdirSync(OUT, { recursive: true });
const statePath = join(OUT, "state.json");
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));

/** fetch that rides out brief network drops (never retries a POST: that could pay twice). */
async function fetchRetry(url, init, tries = init?.method === "POST" ? 1 : 8) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      if (i >= tries) throw e;
      console.log(`  network hiccup (${e.cause?.code ?? e.message}), retrying...`);
      await new Promise((r) => setTimeout(r, 5000 * i));
    }
  }
}
async function api(path, body) {
  const init = body ? { method: "POST", body: JSON.stringify(body) } : {};
  const res = await fetchRetry(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" } });
  const text = await res.text();
  if (!res.ok) throw new Error(`Meshy ${init.method ?? "GET"} ${path} -> ${res.status}: ${text.slice(0, 400)}`);
  return JSON.parse(text);
}
async function waitFor(path, label) {
  let last = -1;
  for (;;) {
    const t = await api(path);
    if (t.progress !== last) {
      console.log(`  ${label}: ${t.status} ${t.progress}%`);
      last = t.progress;
    }
    if (t.status === "SUCCEEDED") return t;
    if (t.status === "FAILED" || t.status === "CANCELED") throw new Error(`${label} ${t.status}: ${JSON.stringify(t.task_error)}`);
    await new Promise((r) => setTimeout(r, 8000));
  }
}
const download = async (url, file) => writeFileSync(file, Buffer.from(await (await fetchRetry(url)).arrayBuffer()));

/**
 * Starts a paid task and returns its id. A request is never sent twice: if the line drops before
 * Meshy's answer arrives, the task may exist all the same, so this looks for the one task that was
 * not in the account's list before the request. One request at a time across all runs on this PC
 * (same lock folder scheme as scripts/meshy-animate.mjs).
 */
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ids = (list) => (Array.isArray(list) ? list : (list.result ?? [])).map((t) => t.id);
async function start(path, body) {
  const lock = join(ROOT, `.sending-${path.split("/").pop()}`);
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      if (Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 120_000) rmSync(lock, { recursive: true, force: true });
      else await pause(1500);
    }
  }
  const alive = setInterval(() => {
    try {
      utimesSync(lock, new Date(), new Date());
    } catch {
      /* the folder is gone: nothing to mark */
    }
  }, 20_000);
  try {
    const before = new Set(ids(await api(`${path}?page_num=1&page_size=10&sort_by=-created_at`)));
    try {
      return (await api(path, body)).result;
    } catch (e) {
      if (String(e.message).startsWith("Meshy POST")) throw e; // Meshy said no: nothing was started
      console.log(`  no answer to the request (${e.cause?.code ?? e.message}); looking for the task...`);
      await pause(20000);
      const found = ids(await api(`${path}?page_num=1&page_size=10&sort_by=-created_at`)).filter((t) => !before.has(t));
      if (found.length !== 1) throw new Error(`cannot tell whether the task was started (${found.length} new tasks in the list): check the account before sending "${id}" again`, { cause: e });
      console.log(`  found it: ${found[0]}`);
      return found[0];
    }
  } finally {
    clearInterval(alive);
    rmSync(lock, { recursive: true, force: true });
  }
}

const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" }[extname(image).toLowerCase()];
if (!mime) throw new Error("the picture must be a PNG, JPG or WebP");
const body = {
  ai_model: "latest",
  model_type: "standard",
  geometry_resolution: geometry,
  should_remesh: true,
  topology: "triangle",
  target_polycount: polys,
  should_texture: true,
  enable_pbr: true,
  texture_resolution: tex,
  pose_mode: "a-pose",
  target_formats: ["glb"],
  multi_view_thumbnails: true,
  thumbnail_resolution: 1024,
};
const price = 30 + (geometry === "standard" ? 0 : 5) + (tex === "8k" ? 5 : 0);
const balance = async () => (await api("/v1/balance")).balance;

console.log(`${id}: ${image}`);
console.log(`  ${JSON.stringify(body)}`);
if (check) {
  console.log(`  would cost about ${price} credits; balance ${await balance()}${state.model ? `; a task is already saved (${state.model}), so a run would cost nothing` : ""}`);
  process.exit(0);
}

if (!state.model) {
  if (!existsSync(image)) throw new Error(`no picture at ${image}`);
  state.image = image;
  state.request = body;
  state.model = await start("/v1/image-to-3d", { ...body, image_url: `data:${mime};base64,${readFileSync(image).toString("base64")}` });
  save();
}
const task = await waitFor(`/v1/image-to-3d/${state.model}`, "3D model");
const glb = join(OUT, "model.glb");
if (!existsSync(glb)) await download(task.model_urls.glb, glb);
for (const [side, url] of Object.entries(task.thumbnail_urls ?? {})) {
  const file = join(OUT, `${side}.png`);
  if (url && !existsSync(file)) await download(url, file);
}
if (task.thumbnail_url && !existsSync(join(OUT, "thumb.png"))) await download(task.thumbnail_url, join(OUT, "thumb.png"));
state.credits = task.consumed_credits ?? null;
state.expires = task.expires_at ? new Date(task.expires_at).toISOString() : null;
state.downloaded = new Date().toISOString();
save();
console.log(`saved ${glb} (${(statSync(glb).size / 1e6).toFixed(1)} MB, ${state.credits} credits)`);
console.log(`  credits left: ${await balance()}`);
