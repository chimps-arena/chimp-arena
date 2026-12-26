// Moves animation clips from one rig of a body onto another rig of the SAME body.
//
// Why: Meshy only animates rigs it made through its API, and the rig it makes is not the one the
// artists delivered: same 24 joints in the same order, but placed a little differently (a few
// percent), named differently, with different skin weights. The game's models keep the artists' rig
// (their six clips, the phone copies, the bone names the game bends for aiming). So the new clips
// are carried over.
//
// How: both rigs deform the same mesh, so "this part of the body is turned this much from how it
// was modelled" means the same thing on both. For every joint and frame, the turn of that body part
// away from its modelled pose is read off the source rig and applied to the target rig's own joint.
// The hips also carry where the body is. Bone lengths stay the target's own.
// This is exact for the pose of every body part; what differs is only how the skin blends across a
// joint, which `drift()` measures on the mesh itself.
//
// It does NOT work between different characters: their modelled poses differ (measured: 25-40
// degrees off at the forearms). Each character needs clips made on its own body.
import * as THREE from "three";

const mat = (a) => new THREE.Matrix4().fromArray(a);

/** A model's skeleton, with what the maths needs. */
export function rigOf(doc) {
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  if (!skin) throw new Error("the model has no skeleton");
  const joints = skin.listJoints();
  const at = new Map(joints.map((j, i) => [j, i]));
  const parent = joints.map((j) => at.get(j.getParentNode()) ?? -1);
  parent.forEach((p, i) => {
    if (p >= i) throw new Error("the skeleton's joints are not listed parents first");
  });
  const ibmAcc = skin.getInverseBindMatrices();
  const ibm = joints.map((_, i) => mat(ibmAcc.getElement(i, [])));
  // What sits above a root joint (the "Armature" node and its scale). Clips never move it.
  const above = joints.map((j, i) => (parent[i] < 0 ? (j.getParentNode() ? mat(j.getParentNode().getWorldMatrix()) : new THREE.Matrix4()) : null));
  const rest = joints.map((j) => ({ t: j.getTranslation(), r: j.getRotation(), s: j.getScale() }));
  const prim = root.listMeshes().flatMap((m) => m.listPrimitives()).find((p) => p.getAttribute("JOINTS_0"));
  return { doc, joints, parent, ibm, above, rest, prim };
}

/** A clip's keys per joint, as plain numbers. */
export function tracksOf(anim, rig) {
  const tracks = rig.joints.map(() => ({}));
  let end = 0;
  for (const ch of anim.listChannels()) {
    const i = rig.joints.indexOf(ch.getTargetNode());
    const path = ch.getTargetPath();
    const s = ch.getSampler();
    if (i < 0 || !s || (path !== "translation" && path !== "rotation" && path !== "scale")) continue;
    if (s.getInterpolation() === "CUBICSPLINE") throw new Error(`clip ${anim.getName()}: curved keys are not supported`);
    const input = s.getInput();
    const output = s.getOutput();
    const n = input.getCount();
    const size = path === "rotation" ? 4 : 3;
    const times = new Float64Array(n);
    const values = new Float64Array(n * size);
    const el = [];
    for (let k = 0; k < n; k++) {
      times[k] = input.getScalar(k);
      output.getElement(k, el);
      for (let c = 0; c < size; c++) values[k * size + c] = el[c];
    }
    tracks[i][path] = { times, values, size, step: s.getInterpolation() === "STEP" };
    end = Math.max(end, times[n - 1] ?? 0);
  }
  return { tracks, end };
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
function sample(track, t, out) {
  const { times, values, size } = track;
  const n = times.length;
  let k = 0;
  if (t >= times[n - 1]) k = n - 1;
  else if (t > times[0]) {
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid;
      else hi = mid;
    }
    k = lo;
  }
  const next = Math.min(k + 1, n - 1);
  const f = track.step || next === k || t <= times[k] ? 0 : (t - times[k]) / (times[next] - times[k]);
  if (size === 4) {
    qa.fromArray(values, k * 4);
    qb.fromArray(values, next * 4);
    qa.slerp(qb, f).normalize().toArray(out);
  } else for (let c = 0; c < 3; c++) out[c] = values[k * 3 + c] + (values[next * 3 + c] - values[k * 3 + c]) * f;
  return out;
}

const vT = new THREE.Vector3();
const vS = new THREE.Vector3();
const qR = new THREE.Quaternion();
const tmp = [];
/** Every joint's world matrix at time t of a clip (tracks = null: the pose the file rests in). */
export function poseAt(rig, tracks, t, out = rig.joints.map(() => new THREE.Matrix4())) {
  for (let i = 0; i < rig.joints.length; i++) {
    const tr = tracks?.[i] ?? {};
    const r = rig.rest[i];
    vT.fromArray(tr.translation ? sample(tr.translation, t, tmp) : r.t);
    qR.fromArray(tr.rotation ? sample(tr.rotation, t, tmp) : r.r);
    vS.fromArray(tr.scale ? sample(tr.scale, t, tmp) : r.s);
    out[i].compose(vT, qR, vS).premultiply(rig.parent[i] < 0 ? rig.above[i] : out[rig.parent[i]]);
  }
  return out;
}

/** The mesh as the skeleton poses it: world position of every vertex. */
export function skinned(rig, world, out) {
  const pos = rig.prim.getAttribute("POSITION");
  const jn = rig.prim.getAttribute("JOINTS_0");
  const wt = rig.prim.getAttribute("WEIGHTS_0");
  const n = pos.getCount();
  out ??= new Float64Array(n * 3);
  const bone = world.map((w, i) => new THREE.Matrix4().multiplyMatrices(w, rig.ibm[i]).elements);
  const p = [];
  const j = [];
  const w = [];
  for (let v = 0; v < n; v++) {
    pos.getElement(v, p);
    jn.getElement(v, j);
    wt.getElement(v, w);
    const sum = w[0] + w[1] + w[2] + w[3] || 1;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < 4; k++) {
      if (!w[k]) continue;
      const e = bone[j[k]];
      const f = w[k] / sum;
      x += f * (e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12]);
      y += f * (e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13]);
      z += f * (e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]);
    }
    out[v * 3] = x;
    out[v * 3 + 1] = y;
    out[v * 3 + 2] = z;
  }
  return out;
}

/**
 * Takes the skeleton out of a rigged model, leaving its mesh standing as the file rests (which
 * for the artists' files is as modelled, arms a little out). For sending a body to be rigged
 * again when its own plain mesh is not at hand or is not vertex for vertex the same.
 */
export function unrig(doc) {
  const root = doc.getRoot();
  const rig = rigOf(doc);
  const world = poseAt(rig, null, 0);
  const bone = world.map((w, i) => new THREE.Matrix4().multiplyMatrices(w, rig.ibm[i]).elements);
  const m = new Float64Array(16);
  const p = [];
  const j = [];
  const w = [];
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const jn = prim.getAttribute("JOINTS_0");
      const wt = prim.getAttribute("WEIGHTS_0");
      if (!jn || !wt) continue;
      const pos = prim.getAttribute("POSITION");
      const dirs = [prim.getAttribute("NORMAL"), prim.getAttribute("TANGENT")].filter(Boolean);
      for (let v = 0; v < pos.getCount(); v++) {
        jn.getElement(v, j);
        wt.getElement(v, w);
        const sum = w[0] + w[1] + w[2] + w[3] || 1;
        m.fill(0);
        for (let k = 0; k < 4; k++) if (w[k]) for (let c = 0; c < 16; c++) m[c] += (w[k] / sum) * bone[j[k]][c];
        pos.getElement(v, p);
        pos.setElement(v, [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]);
        for (const a of dirs) {
          a.getElement(v, p);
          const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2];
          const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2];
          const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2];
          const len = Math.hypot(x, y, z) || 1;
          a.setElement(v, a.getElementSize() === 4 ? [x / len, y / len, z / len, p[3]] : [x / len, y / len, z / len]);
        }
      }
      prim.setAttribute("JOINTS_0", null).setAttribute("WEIGHTS_0", null);
    }
  }
  for (const a of root.listAnimations()) a.dispose();
  const scene = root.listScenes()[0];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    // A skinned mesh ignores where its node sits; a plain one does not. Give it a node of its own at the top.
    node.setMesh(null).setSkin(null);
    scene.addChild(doc.createNode(mesh.getName() || "mesh").setMesh(mesh));
  }
  for (const s of root.listSkins()) s.dispose();
}

/**
 * How the target's mesh sits against the source's: target = source * scale + offset, and which
 * source vertex is each target vertex (`pair`). Throws if they are not the same body.
 *
 * The two files do not list the vertices alike: a mesh that has been through Meshy comes back
 * with a few more of them (6,076 for 6,054 on one body; it splits some along the seams of the
 * picture), in its own order. So each target vertex is paired with the source vertex standing
 * in the same place while both bodies rest.
 */
function fit(target, source) {
  const a = skinned(target, poseAt(target, null, 0));
  const b = skinned(source, poseAt(source, null, 0));
  const box = (m, c) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = c; i < m.length; i += 3) {
      lo = Math.min(lo, m[i]);
      hi = Math.max(hi, m[i]);
    }
    return { size: hi - lo, mid: (hi + lo) / 2 };
  };
  const boxA = [0, 1, 2].map((c) => box(a, c));
  const boxB = [0, 1, 2].map((c) => box(b, c));
  const height = boxA[1].size;
  const scale = height / boxB[1].size;
  // First by the two bodies' outlines, then again by the vertices that pairing found.
  const offset = boxA.map((x, c) => x.mid - boxB[c].mid * scale);
  const nA = a.length / 3;
  const nB = b.length / 3;
  const pair = new Uint32Array(nA);
  let worst = 0;
  for (let pass = 0; pass < 2; pass++) {
    const sum = [0, 0, 0];
    worst = 0;
    for (let i = 0; i < nA; i++) {
      // Where this vertex would be in the source's own space.
      const x = (a[i * 3] - offset[0]) / scale;
      const y = (a[i * 3 + 1] - offset[1]) / scale;
      const z = (a[i * 3 + 2] - offset[2]) / scale;
      let best = Infinity;
      let at = 0;
      for (let k = 0; k < nB; k++) {
        const d = (b[k * 3] - x) ** 2 + (b[k * 3 + 1] - y) ** 2 + (b[k * 3 + 2] - z) ** 2;
        if (d < best) {
          best = d;
          at = k;
        }
      }
      pair[i] = at;
      worst = Math.max(worst, Math.sqrt(best) * scale);
      for (let c = 0; c < 3; c++) sum[c] += a[i * 3 + c] - b[at * 3 + c] * scale;
    }
    if (pass === 0) for (let c = 0; c < 3; c++) offset[c] = sum[c] / nA;
  }
  if (worst / height > 0.02) throw new Error(`not the same body at rest: vertices up to ${((worst / height) * 100).toFixed(1)}% of its height apart`);
  return { scale, offset: new THREE.Vector3(...offset), height, restGap: worst / height, pair };
}

/** A joint's name without the rig's own spelling: "mixamorig:Spine1", Meshy's "Spine01" and "spine1" are the same joint. */
const MESHY_NAMES = { spine02: "spine", spine01: "spine1", spine: "spine2", head_end: "headtop_end" };
const plain = (name) => name.replace(/^mixamorig:?/i, "").toLowerCase();

/**
 * Which source joint drives each target joint (-1: none, that joint keeps its own pose).
 * The artists' rigs name the spine upward (Spine, Spine1, Spine2), Meshy's downward (Spine02,
 * Spine01, Spine); five older artists' rigs list the legs first and have no joint at the top of
 * the head. So joints are matched by what they are, not by where they come in the list, and the
 * match is checked against the skeletons' shape: a joint's parent must be matched to its
 * partner's parent.
 */
function matchJoints(A, B) {
  const byName = new Map(B.joints.map((j, i) => [MESHY_NAMES[plain(j.getName())] ?? plain(j.getName()), i]));
  const match = A.joints.map((j) => byName.get(plain(j.getName())) ?? -1);
  if (match[0] < 0) throw new Error(`no partner for the root joint "${A.joints[0].getName()}"`);
  match.forEach((b, a) => {
    if (b < 0 || A.parent[a] < 0) return;
    // Nearest matched ancestor on both sides must be partners.
    let pa = A.parent[a];
    while (pa >= 0 && match[pa] < 0) pa = A.parent[pa];
    let pb = B.parent[b];
    const partners = new Set(match);
    while (pb >= 0 && !partners.has(pb)) pb = B.parent[pb];
    if (pa >= 0 && match[pa] !== pb) throw new Error(`the skeletons are not built the same way at "${A.joints[a].getName()}"`);
  });
  return match;
}

/**
 * Copies clips from `sourceDoc` (another rig of the same body) into `targetDoc`.
 *   names: { "<clip name in the source>": "<name to give it in the target>" }; clips not named are left out.
 *   fps:   keys per second written (the model packer thins them afterwards).
 * Returns one line of facts per clip, with how far the target's mesh is from the source's over the clip.
 */
export function transferClips(targetDoc, sourceDoc, names, { fps = 20 } = {}) {
  const A = rigOf(targetDoc);
  const B = rigOf(sourceDoc);
  const match = matchJoints(A, B);
  const rootB = match[0];
  const { scale, offset, height, pair } = fit(A, B);
  const n = A.joints.length;
  const q = (m) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));
  // How each joint is turned while the body stands as modelled (the pose both files rest in; `fit`
  // has just checked that this is the same pose of the same body on both).
  const restA = poseAt(A, null, 0);
  const restB = poseAt(B, null, 0);
  const restRotA = restA.map(q);
  // Per target joint: its partner's rest turn, undone (identity where it has no partner).
  const restRotBinv = match.map((b) => (b < 0 ? new THREE.Quaternion() : q(restB[b]).invert()));
  const aboveA = A.above[0] ?? new THREE.Matrix4();
  const aboveAinv = aboveA.clone().invert();
  const aboveRotAinv = q(aboveA).invert();
  // hipsRestA - offset - scale * hipsRestB: what the hips' turn has to carry along.
  const lever = new THREE.Vector3().setFromMatrixPosition(restA[0]).sub(offset).addScaledVector(new THREE.Vector3().setFromMatrixPosition(restB[rootB]), -scale);

  const buffer = targetDoc.getRoot().listBuffers()[0];
  const report = [];
  const source = new Map(sourceDoc.getRoot().listAnimations().map((a) => [a.getName(), a]));
  for (const [from, to] of Object.entries(names)) {
    const anim = source.get(from);
    if (!anim) throw new Error(`the source has no clip "${from}" (it has: ${[...source.keys()].join(", ")})`);
    for (const old of targetDoc.getRoot().listAnimations()) if (old.getName() === to) old.dispose();
    const { tracks, end } = tracksOf(anim, B);
    const frames = Math.max(2, Math.round(end * fps) + 1);
    const times = new Float32Array(frames);
    const rot = Array.from({ length: n }, () => new Float32Array(frames * 4));
    const hips = new Float32Array(frames * 3);
    const worldB = B.joints.map(() => new THREE.Matrix4());
    const turn = Array.from({ length: n }, () => new THREE.Quaternion());
    const worldRotA = Array.from({ length: n }, () => new THREE.Quaternion());
    const local = new THREE.Quaternion();
    const at = new THREE.Vector3();
    for (let f = 0; f < frames; f++) {
      const t = (f / (frames - 1)) * end;
      times[f] = t;
      poseAt(B, tracks, t, worldB);
      for (let i = 0; i < n; i++) {
        // This body part's turn away from the modelled pose. A joint with no partner turns with its parent.
        if (match[i] >= 0) turn[i].copy(q(worldB[match[i]])).multiply(restRotBinv[i]);
        else turn[i].copy(A.parent[i] < 0 ? turn[i].identity() : turn[A.parent[i]]);
        worldRotA[i].copy(turn[i]).multiply(restRotA[i]);
        local.copy(A.parent[i] < 0 ? aboveRotAinv : worldRotA[A.parent[i]].clone().invert()).multiply(worldRotA[i]);
        // Keep neighbouring keys on the same side of the sphere, so thinning them later cannot take the long way round.
        if (f > 0 && rot[i][(f - 1) * 4] * local.x + rot[i][(f - 1) * 4 + 1] * local.y + rot[i][(f - 1) * 4 + 2] * local.z + rot[i][(f - 1) * 4 + 3] * local.w < 0) local.set(-local.x, -local.y, -local.z, -local.w);
        local.toArray(rot[i], f * 4);
      }
      at.setFromMatrixPosition(worldB[rootB]).multiplyScalar(scale).add(offset).add(vT.copy(lever).applyQuaternion(turn[0])).applyMatrix4(aboveAinv);
      at.toArray(hips, f * 3);
    }
    const out = targetDoc.createAnimation(to);
    const input = targetDoc.createAccessor().setType("SCALAR").setArray(times).setBuffer(buffer);
    const add = (node, path, type, array) => {
      const sampler = targetDoc.createAnimationSampler().setInput(input).setOutput(targetDoc.createAccessor().setType(type).setArray(array).setBuffer(buffer)).setInterpolation("LINEAR");
      out.addSampler(sampler).addChannel(targetDoc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
    };
    for (let i = 0; i < n; i++) if (match[i] >= 0) add(A.joints[i], "rotation", "VEC4", rot[i]);
    add(A.joints[0], "translation", "VEC3", hips);

    // Measure on the mesh: the target with what was just written, against the source with its original.
    const written = tracksOf(out, A).tracks;
    let sum = 0;
    let count = 0;
    let worst = 0;
    const checks = Math.min(frames, 16);
    for (let c = 0; c < checks; c++) {
      const t = (c / Math.max(1, checks - 1)) * end;
      const a = skinned(A, poseAt(A, written, t));
      const b = skinned(B, poseAt(B, tracks, t));
      for (let i = 0; i < a.length; i += 3) {
        const k = pair[i / 3] * 3;
        const d = Math.hypot(a[i] - b[k] * scale - offset.x, a[i + 1] - b[k + 1] * scale - offset.y, a[i + 2] - b[k + 2] * scale - offset.z) / height;
        sum += d;
        count++;
        worst = Math.max(worst, d);
      }
    }
    report.push({ from, to, seconds: +end.toFixed(2), frames, meanDriftPct: +((sum / count) * 100).toFixed(2), worstDriftPct: +(worst * 100).toFixed(2) });
  }
  return report;
}
