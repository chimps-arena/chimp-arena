// Rigs one model with the Meshy API and gets animations for it from Meshy's library.
//
//   node --env-file=.env.local scripts/meshy-animate.mjs <name> --src "<the model .glb>" --set combat
//     --src              the model: a plain mesh, or a rigged file (its skeleton is taken out and the
//                        mesh sent standing as that file rests, so it is vertex for vertex the same body)
//     --set <name>       a set from scripts/meshy-clips.json: the animations, their names in the game, the kind of rig
//     or  --actions 690,694 --names Rifle_Walk,Rifle_Strafe_Left [--quadruped]
//     [--height 1.7]     metres; Meshy scales the rig to it (two-legged default 1.7; animals keep their size)
//
// What it costs: rigging 5 credits, then 3 credits per animation (at most 10 a request).
// What it leaves in MATERIALS/meshy-api/anim/<name>/:
//   upload.glb   the model as sent (same mesh, pictures shrunk to 1024 px: the rig does not need more)
//   rig.glb      Meshy's rigged model
//   anim.glb     the rigged model with every requested animation as its own clip (a second set: anim-2.glb)
//   state.json   the task ids, so a re-run after a crash or a network drop picks the same tasks up
//                instead of paying again, and the clips' game names. Delete it to start over.
// Meshy deletes API results after 3 days, so everything is downloaded at once.
//
// It only talks to Meshy and writes to that folder. scripts/optimize-models.mjs puts the clips
// into the game model (scripts/transfer-clips.mjs carries them onto the artists' rig).
//
// Needs MESHY_API_KEY in .env.local (never commit it).
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import sharp from "sharp";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { textureCompress, prune, dedup } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";
import { unrig } from "./transfer-clips.mjs";

const API = "https://api.meshy.ai/openapi";
const KEY = process.env.MESHY_API_KEY;
if (!KEY) throw new Error("MESHY_API_KEY missing: add it to .env.local and run with --env-file=.env.local");

const args = process.argv.slice(2);
const name = args[0];
const flag = (n, fallback) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : fallback;
};
const src = flag("--src");
const setName = flag("--set");
const set = setName ? JSON.parse(readFileSync(new URL("./meshy-clips.json", import.meta.url), "utf8"))[setName] : null;
if (setName && !set) throw new Error(`no set "${setName}" in scripts/meshy-clips.json`);
const actions = set ? set.clips.map(([id]) => id) : (flag("--actions", "") || "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 0);
const names = set ? set.clips.map(([, n]) => n) : (flag("--names", "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const quadruped = set ? set.rig === "quadruped" : args.includes("--quadruped");
if (!name || name.startsWith("--") || !src || actions.length === 0 || actions.length > 10 || names.length !== actions.length) {
  throw new Error('usage: meshy-animate.mjs <name> --src "<model .glb>" (--set <set> | --actions id,id,... --names a,b,... [--quadruped]) [--height m]   (1 to 10 animations, one name each)');
}

const OUT = join(process.env.MESHY_RAW_DIR ?? join(homedir(), "OneDrive", "Desktop", "MATERIALS", "meshy-api"), "anim", name);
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
 * Starts a paid task and returns its id. A request is never sent twice. If the line drops before
 * Meshy's answer arrives, the task may exist all the same, so this looks for it among the newest
 * tasks instead of asking (and paying) again: it is the one that was not there before the request.
 *
 * Several of these scripts may run at once (the roster is sent three bodies at a time), and the
 * list of tasks is the account's, not this run's. So one request at a time is made per kind of
 * task, across all runs on this PC: a lock folder is held from "what is there now" to "the
 * answer, or the search for it", and the new task can only be this run's.
 */
const LOCKS = join(OUT, "..");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const ids = (list) => (Array.isArray(list) ? list : (list.result ?? [])).map((t) => t.id);
async function start(path, body) {
  const lock = join(LOCKS, `.sending-${path.split("/").pop()}`);
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      // Left behind by a run that was stopped mid-request? A live one marks its lock every 20 seconds.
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
      const found = ids(await api(`${path}?page_num=1&page_size=10&sort_by=-created_at`)).filter((id) => !before.has(id));
      if (found.length !== 1) throw new Error(`cannot tell whether the task was started (${found.length} new tasks in the list): check the account before sending "${name}" again`, { cause: e });
      console.log(`  found it: ${found[0]}`);
      return found[0];
    }
  } finally {
    clearInterval(alive);
    rmSync(lock, { recursive: true, force: true });
  }
}

/* 1. the model as Meshy gets it: the artists' mesh untouched, pictures at 1024 px so the upload is a few MB */
const upload = join(OUT, "upload.glb");
if (!existsSync(upload)) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(src);
  if (doc.getRoot().listSkins().length) unrig(doc);
  await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, resize: [1024, 1024] }));
  // Meshy reads plain GLB: no compression extensions in what is sent.
  for (const ext of doc.getRoot().listExtensionsUsed()) if (/meshopt|draco|quantization/i.test(ext.extensionName)) ext.dispose();
  await io.write(upload, doc);
}
const bytes = readFileSync(upload);
console.log(`${name}: ${(bytes.length / 1e6).toFixed(1)} MB to send, ${quadruped ? "four-legged" : "two-legged"}, animations ${actions.join(", ")}`);

/* 2. the rig (5 credits) */
if (!state.rig) {
  const body = { model_url: `data:model/gltf-binary;base64,${bytes.toString("base64")}` };
  if (quadruped) body.animation_type = "quadruped";
  const height = Number(flag("--height", ""));
  if (height > 0) body.height_meters = height;
  state.rig = await start("/v1/rigging", body);
  save();
}
const rig = await waitFor(`/v1/rigging/${state.rig}`, "rig");
const rigFile = join(OUT, "rig.glb");
if (!existsSync(rigFile)) await download(rig.result.rigged_character_glb_url, rigFile);
console.log(`  rig: ${rig.consumed_credits ?? "?"} credits, kept until ${new Date(rig.expires_at).toISOString().slice(0, 10)}`);

/* 3. the animations (3 credits each), all in one file */
const key = actions.join(",");
state.anim ??= {};
state.names ??= {};
state.names[key] = names; // in the order asked: Meshy writes the clips in that order
save();
if (!state.anim[key]) {
  state.anim[key] = await start("/v1/animations", actions.length === 1 ? { rig_task_id: state.rig, action_id: actions[0] } : { rig_task_id: state.rig, action_ids: actions });
  save();
}
const anim = await waitFor(`/v1/animations/${state.anim[key]}`, "animations");
const nth = Object.keys(state.anim).indexOf(key);
const animFile = join(OUT, nth === 0 ? "anim.glb" : `anim-${nth + 1}.glb`);
if (!existsSync(animFile)) await download(anim.result.animation_glb_url, animFile);
console.log(`  animations: ${anim.consumed_credits ?? "?"} credits -> ${animFile}`);
const left = await api("/v1/balance");
console.log(`  credits left: ${left.balance}`);
