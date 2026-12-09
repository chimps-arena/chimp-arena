// Paste into the browser console on /astroworld/model-preview. Lists meshes with broken (NaN) geometry.
(() => {
  const s = window.__mpScene;
  const bad = [];
  let n = 0;
  s.traverse((o) => {
    if (o.type !== "Mesh") return;
    n++;
    const g = o.geometry;
    for (const k of ["position", "normal", "uv"]) {
      const a = g.getAttribute(k);
      if (!a) continue;
      for (let i = 0; i < a.count * a.itemSize; i++) {
        const v = a.isInterleavedBufferAttribute ? a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize) : a.array[i];
        if (!Number.isFinite(v)) { bad.push(g.type + "." + k + " " + o.material.type + " r=" + (o.geometry.parameters ? JSON.stringify(o.geometry.parameters).slice(0, 60) : "")); break; }
      }
    }
  });
  const t = {}; s.traverse((o) => (t[o.type] = (t[o.type] || 0) + 1));
  return JSON.stringify(t) + " | " + n + " meshes; bad: " + JSON.stringify(bad.slice(0, 8));
})()
