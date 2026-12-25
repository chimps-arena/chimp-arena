// The picture a shared link shows, and the icon in the browser tab.
//
//   node scripts/make-share-art.mjs
//
// Both carry the site's look (app/globals.css: violet and gold, the crown
// mark, the homepage cast) so a link on X or Telegram looks like the page it
// opens. Writes:
//
//   public/og.jpg          1200 x 630, the link preview (app/layout.tsx)
//   app/icon.png           256 x 256, the browser tab
//   app/apple-icon.png     180 x 180, an iPhone's home screen
//   app/favicon.ico        16, 32 and 48 px, for older browsers
//
// The share picture is laid out as a web page and photographed, so it needs
// Chrome or Edge (set CHROME_PATH to choose one) and a connection, for the
// title font. The icons are drawn here and need neither.
//
// Rerun it when the homepage cast changes (CAST in app/page.tsx, pictures
// from scripts/make-chimp-renders.mjs). After a change to the share picture,
// raise the number in SHARE_PICTURE (app/layout.tsx): X, Telegram and the
// rest keep their own copy of a picture until its address changes.
//
// The token's own logo (public/brand/chimp-logo*.png) is a listing asset and
// is not touched.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";

const VIOLET = "#b57bff";
const GOLD = "#ffc53d";
const NIGHT = "#06030e";

/** The crown of components/glyphs.tsx (CrownMark), on a 48 x 40 grid. */
const CROWN = "M5 11 L14 27 L24 5 L34 27 L43 11 L39 35 H9 Z";
const CROWN_FOLD = "M17 35 L24 21 L31 35";

/* ---------- the icons ---------- */

/**
 * A gold crown on a violet tile. `fine` adds the rim and the fold inside the
 * crown; at 16 and 32 px those turn to mush, so the small sizes get a bigger,
 * plainer crown. `square` fills the whole tile (iOS rounds the corners itself
 * and paints see-through areas black).
 */
function iconSvg({ fine, square }) {
  const wide = fine ? 60 : 70; // the crown's width, of a 100-unit tile
  const k = wide / 38;
  const move = `translate(${50 - 24 * k} ${(fine ? 51 : 50.5) - 20 * k}) scale(${k})`;
  const corner = square ? 0 : 22;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4b2a9c"/><stop offset="1" stop-color="#150a33"/>
    </linearGradient>
    <radialGradient id="lamp" cx="0.5" cy="0.08" r="0.75">
      <stop offset="0" stop-color="#c79bff" stop-opacity="0.55"/><stop offset="1" stop-color="#c79bff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff3c4"/><stop offset="0.48" stop-color="${GOLD}"/><stop offset="1" stop-color="#e8950c"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="${corner}" fill="url(#tile)"/>
  <rect width="100" height="100" rx="${corner}" fill="url(#lamp)"/>
  ${fine && !square ? `<rect x="2" y="2" width="96" height="96" rx="${corner - 2}" fill="none" stroke="${VIOLET}" stroke-opacity="0.75" stroke-width="2.5"/>` : ""}
  <g transform="${move}" stroke-linejoin="round" stroke-linecap="round">
    <path d="${CROWN}" fill="url(#gold)" stroke="url(#gold)" stroke-width="${fine ? 2.4 : 1.6}"/>
    ${fine ? `<path d="${CROWN_FOLD}" fill="none" stroke="#2a1560" stroke-width="2.6"/>` : ""}
  </g>
</svg>`;
}

/** Drawn at four times the size and scaled down: cleaner edges at 16 px. */
const iconPng = (px, shape) =>
  sharp(Buffer.from(iconSvg(shape)), { density: 72 * ((px * 4) / 100) })
    .resize(px, px, { kernel: "lanczos3" })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();

/** An .ico is a small table of contents followed by the pictures, here PNGs. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length);
  head.writeUInt16LE(1, 2); // 1 = icon
  head.writeUInt16LE(pictures.length, 4);
  let at = head.length;
  pictures.forEach(({ px, png }, i) => {
    const row = 6 + 16 * i;
    head.writeUInt8(px, row);
    head.writeUInt8(px, row + 1);
    head.writeUInt16LE(1, row + 4); // colour planes
    head.writeUInt16LE(32, row + 6); // bits a pixel
    head.writeUInt32LE(png.length, row + 8);
    head.writeUInt32LE(at, row + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...pictures.map((p) => p.png)]);
}

writeFileSync("app/icon.png", await iconPng(256, { fine: true, square: false }));
writeFileSync("app/apple-icon.png", await sharp(await iconPng(180, { fine: true, square: true })).flatten({ background: NIGHT }).png({ compressionLevel: 9 }).toBuffer());
writeFileSync(
  "app/favicon.ico",
  ico([
    { px: 16, png: await iconPng(16, { fine: false, square: false }) },
    { px: 32, png: await iconPng(32, { fine: false, square: false }) },
    { px: 48, png: await iconPng(48, { fine: true, square: false }) },
  ]),
);
console.log("icons: app/icon.png, app/apple-icon.png, app/favicon.ico");

/* ---------- the share picture ---------- */

/** The homepage cast, left to right: keep in step with CAST in app/page.tsx. */
const CAST = [
  { id: "rare-deezy-chimp", tint: "#f65ce8", art: "6S4XxUpmuXYEviZart1YqsxuHnHvejhuV4ryHXPuvNkj" },
  { id: "chimp-1of1-kill-boy-tommy", tint: GOLD, art: "6G2rCTRKFj8NNLSV5oGXKwUQqRoS6RbpNBh9rXRHH5XP", lead: true },
  { id: "std-alena-the-wrench", tint: VIOLET, art: "8cTQfRdtSVBovdjRikCVPmH14GJb9BKQQkfpUpZxWoT3" },
];

/** A character's hero cut-out: one file, or the widest of a set (<id>-<width>.webp). */
function heroPicture(id) {
  const dir = "public/chimps/hero";
  if (existsSync(`${dir}/${id}.webp`)) return `/chimps/hero/${id}.webp`;
  const sizes = readdirSync(dir)
    .map((f) => f.match(new RegExp(`^${id}-(\\d+)\\.webp$`)))
    .filter(Boolean)
    .sort((a, b) => b[1] - a[1]);
  if (sizes.length === 0) throw new Error(`No hero picture for ${id} in ${dir} - run scripts/make-chimp-renders.mjs`);
  return `/chimps/hero/${sizes[0][0]}`;
}

const W = 1200;
const H = 630;
const PAGE = /* html */ `<!doctype html>
<meta charset="utf-8" />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,600;1,700&display=block" />
<style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${NIGHT}; }
  body { position: relative; font-family: "Chakra Petch", sans-serif; color: #f4f0ff; text-transform: uppercase; }

  /* the page's night sky: nebula, a faint grid, a few stars */
  .sky { position: absolute; inset: 0; background:
    radial-gradient(640px 560px at 24% 42%, rgba(139, 92, 246, 0.5), transparent 70%),
    radial-gradient(560px 440px at 100% 0%, rgba(214, 92, 246, 0.3), transparent 68%),
    radial-gradient(620px 380px at 78% 112%, rgba(109, 70, 255, 0.36), transparent 70%); }
  .grid { position: absolute; inset: 0; background-image:
    linear-gradient(rgba(181, 123, 255, 0.09) 1px, transparent 1px),
    linear-gradient(90deg, rgba(181, 123, 255, 0.09) 1px, transparent 1px);
    background-size: 48px 48px; -webkit-mask-image: radial-gradient(ellipse at 62% 45%, #000 20%, transparent 80%); }
  .stars { position: absolute; inset: 0; background-image:
    radial-gradient(1.5px 1.5px at 20% 30%, rgba(255, 255, 255, 0.9), transparent),
    radial-gradient(1.5px 1.5px at 68% 12%, rgba(255, 255, 255, 0.7), transparent),
    radial-gradient(1.5px 1.5px at 40% 78%, rgba(255, 255, 255, 0.6), transparent),
    radial-gradient(2px 2px at 88% 52%, rgba(255, 255, 255, 0.8), transparent),
    radial-gradient(1.5px 1.5px at 8% 62%, rgba(255, 255, 255, 0.6), transparent);
    background-size: 620px 620px, 480px 480px, 700px 700px, 800px 800px, 520px 520px; }

  /* the cast, as on the homepage (.cast in globals.css), closer in */
  .cast { --s: 44px; position: absolute; left: 22px; top: 0; width: 596px; height: ${H}px; display: flex; isolation: isolate; }
  .slot { position: relative; flex: 1 1 0; min-width: 0; }
  .slot + .slot { margin-left: calc(8px - var(--s)); }
  .frame { position: absolute; inset: 112px 0 -60px 0; z-index: 1; filter: drop-shadow(0 0 16px color-mix(in srgb, var(--tint) 55%, transparent)); }
  .slant { position: absolute; inset: 0; overflow: hidden; isolation: isolate; background: #0d0720;
    clip-path: polygon(var(--s) 0, 100% 0, calc(100% - var(--s)) 100%, 0 100%); }
  .slant::after { content: ""; position: absolute; inset: 0; z-index: 2; background: color-mix(in srgb, var(--tint) 75%, transparent);
    clip-path: polygon(evenodd, var(--s) 0, 100% 0, calc(100% - var(--s)) 100%, 0 100%, var(--s) 0,
      calc(var(--s) + 2px) 3px, calc(100% - 4px) 3px, calc(100% - var(--s) - 2px) calc(100% - 3px), 4px calc(100% - 3px), calc(var(--s) + 2px) 3px); }
  .backdrop { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; object-fit: cover; transform: scale(1.25); filter: blur(7px) saturate(1.35) brightness(0.85); }
  .haze { position: absolute; inset: 0; z-index: -1; background:
    radial-gradient(90% 55% at 50% 0%, color-mix(in srgb, var(--tint) 38%, transparent), transparent 70%),
    linear-gradient(180deg, transparent 45%, rgba(6, 3, 14, 0.8) 100%); }
  .figure { position: absolute; left: 50%; bottom: -212px; z-index: 3; height: 810px; aspect-ratio: 2 / 3; translate: -50% 0;
    filter: drop-shadow(0 14px 14px rgba(6, 3, 14, 0.6)); }
  .slot[data-lead] .figure { z-index: 4; height: 890px; bottom: -246px; }
  .figure img { width: 100%; height: 100%; object-fit: contain; object-position: 50% 100%; }
  /* the figures sink into the dark at the bottom edge, not cut by it */
  .floor { position: absolute; left: 0; right: 0; bottom: 0; height: 150px; z-index: 5; background: linear-gradient(180deg, transparent, rgba(6, 3, 14, 0.92)); }

  /* the lockup, as in the header and the homepage */
  .lockup { position: absolute; left: 686px; right: 44px; top: 0; bottom: 0; z-index: 6; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; }
  .crown { width: 112px; height: auto; color: ${VIOLET}; filter: drop-shadow(0 0 12px rgba(181, 123, 255, 0.85)); }
  .title { margin-top: 10px; font-size: 80px; font-weight: 700; font-style: italic; letter-spacing: 0.03em; line-height: 1; white-space: nowrap; padding-right: 0.12em;
    background: linear-gradient(180deg, #ffffff 0%, #ebe4ff 36%, #a394d8 52%, #f3eeff 68%, #bba9f0 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 3px 0 rgba(44, 18, 96, 0.95)) drop-shadow(0 0 26px rgba(181, 123, 255, 0.6)); }
  .sub { margin-top: 12px; font-size: 34px; font-weight: 700; font-style: italic; letter-spacing: 0.3em; line-height: 1; white-space: nowrap;
    background: linear-gradient(180deg, #fff3c4 0%, ${GOLD} 48%, #e8950c 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
    filter: drop-shadow(0 0 16px rgba(255, 197, 61, 0.45)); }
  .line { margin-top: 34px; font-size: 28px; font-weight: 600; letter-spacing: 0.2em; color: #d9d0f5; white-space: nowrap; }
  .where { position: relative; margin-top: 30px; padding: 14px 30px 14px 26px; font-size: 27px; font-weight: 600; letter-spacing: 0.16em; color: ${GOLD};
    background: rgba(255, 197, 61, 0.08); clip-path: polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%); }
  /* its outline, slanted ends included (a border would be cut off there) */
  .where::after { content: ""; position: absolute; inset: 0; background: color-mix(in srgb, ${GOLD} 75%, transparent);
    clip-path: polygon(evenodd, 14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%, 14px 0,
      15.5px 2px, calc(100% - 2.5px) 2px, calc(100% - 15.5px) calc(100% - 2px), 2.5px calc(100% - 2px), 15.5px 2px); }
</style>
<div class="sky"></div><div class="grid"></div><div class="stars"></div>
<div class="cast">
  ${CAST.map(
    (c) => `<div class="slot"${c.lead ? " data-lead" : ""} style="--tint:${c.tint}">
    <div class="frame"><div class="slant"><img class="backdrop" src="/nft-thumbs/${c.art}.webp" /><span class="haze"></span></div></div>
    <div class="figure"><img src="${heroPicture(c.id)}" /></div>
  </div>`,
  ).join("\n  ")}
  <div class="floor"></div>
</div>
<div class="lockup">
  <svg class="crown" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
    <path d="${CROWN}" /><path d="${CROWN_FOLD}" stroke-width="2.4" />
  </svg>
  <div class="title">Astrochimpz</div>
  <div class="sub">Chimp Arena</div>
  <div class="line">Space game on Solana</div>
  <div class="where">astrochimpz.com</div>
</div>
<script>
  // Fit the title to the room beside the cast, then say when everything is in.
  window.ready = (async () => {
    await document.fonts.load('italic 700 80px "Chakra Petch"');
    await document.fonts.load('600 25px "Chakra Petch"');
    if (!document.fonts.check('italic 700 80px "Chakra Petch"')) return "The title font did not load (fonts.googleapis.com) - check the connection";
    await Promise.all([...document.images].map((img) => img.decode()));
    const room = document.querySelector(".lockup").clientWidth;
    const title = document.querySelector(".title");
    title.style.fontSize = Math.floor((80 * room) / title.getBoundingClientRect().width) + "px";
    return "ok";
  })().catch((e) => String(e));
</script>`;

/* a local server: the page and the pictures it uses */
const ROOTS = { "/chimps/": resolve("public/chimps"), "/nft-thumbs/": resolve("public/nft-thumbs") };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/") return void res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  for (const [prefix, root] of Object.entries(ROOTS)) {
    if (!path.startsWith(prefix)) continue;
    const file = join(root, normalize(path.slice(prefix.length)));
    if (!file.startsWith(root) || extname(file) !== ".webp") break;
    try {
      return void res.writeHead(200, { "content-type": "image/webp" }).end(await readFile(file));
    } catch {
      break;
    }
  }
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

/* a headless browser, driven over the DevTools protocol (as in make-chimp-renders.mjs) */
const CHROME =
  process.env.CHROME_PATH ??
  ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
if (!CHROME) throw new Error("No Chrome or Edge found - set CHROME_PATH");
const PORT = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(
  CHROME,
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), `share-art-${PORT}`)}`, `--window-size=${W},${H}`, "--hide-scrollbars", "--disable-extensions", "--no-first-run", "about:blank"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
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

  // Photographed at twice the size and scaled down: cleaner edges on the type.
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  await send("Page.enable");
  await send("Page.navigate", { url: ORIGIN });
  let state;
  for (let i = 0; i < 200 && !state; i++) {
    await sleep(150);
    const r = await send("Runtime.evaluate", { expression: "window.ready", returnByValue: true, awaitPromise: true });
    state = r.result?.result?.value;
  }
  if (state !== "ok") throw new Error(state ?? "The share picture's page did not load");
  await sleep(300);
  const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  await sharp(Buffer.from(shot.result.data, "base64"))
    .resize(W, H, { kernel: "lanczos3" })
    .flatten({ background: NIGHT })
    .jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile("public/og.jpg");
  console.log(`share picture: public/og.jpg, ${(statSync("public/og.jpg").size / 1024).toFixed(0)} KB`);
} finally {
  chrome.kill();
  server.close();
}
