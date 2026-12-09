// Paste into the browser console on /astroworld/model-preview?m=<name>&ortho=1&signs=0 (or pass to
// astroworld-snapshot.mjs as an eval step). Ray-probes the model from all four sides and from above,
// and returns where its surfaces are, so overlays can be placed exactly.
(() => {
  const P = window.__mpProbe; if (!P) return "no probe";
  const front = (x, y) => { const h = P([x, y, 30], [0, 0, -1]); return h ? h[2] : "-"; };
  const back = (x, y) => { const h = P([x, y, -30], [0, 0, 1]); return h ? h[2] : "-"; };
  const left = (z, y) => { const h = P([-30, y, z], [1, 0, 0]); return h ? h[0] : "-"; };
  const right = (z, y) => { const h = P([30, y, z], [-1, 0, 0]); return h ? h[0] : "-"; };
  const down = (x, z) => { const h = P([x, 30, z], [0, -1, 0]); return h ? h[1] : "-"; };
  const r = (a, b, s) => { const o = []; for (let v = a; v <= b + 1e-6; v += s) o.push(+v.toFixed(2)); return o; };
  const out = [];
  out.push("x cols: " + r(-6, 6, 0.5).join(" "));
  for (const y of r(0.5, 11.5, 1)) out.push("back z @y" + y + ": " + r(-6, 6, 0.5).map((x) => back(x, y)).join(" "));
  for (const y of r(0.5, 11.5, 1)) out.push("front z @y" + y + ": " + r(-6, 6, 0.5).map((x) => front(x, y)).join(" "));
  out.push("z cols: " + r(-3.5, 3.5, 0.5).join(" "));
  for (const y of r(0.5, 11.5, 1)) out.push("left x @y" + y + ": " + r(-3.5, 3.5, 0.5).map((z) => left(z, y)).join(" "));
  for (const y of r(0.5, 11.5, 1)) out.push("right x @y" + y + ": " + r(-3.5, 3.5, 0.5).map((z) => right(z, y)).join(" "));
  for (const z of [-3, -2, -1, 0, 1, 2, 3]) out.push("top y @z" + z + ": " + r(-6, 6, 0.5).map((x) => down(x, z)).join(" "));
  return out.join("\n");
})()
