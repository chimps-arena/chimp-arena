// The picture a shared link shows, the art behind a player's share card, and
// the icon in the browser tab.
//
//   node scripts/make-share-art.mjs              all of them
//   node scripts/make-share-art.mjs card         only the ones named: icons, share, card
//
// They carry the site's look (app/globals.css: violet and gold, the crown
// mark, the homepage cast) so a link on X or Telegram looks like the page it
// opens. Writes:
//
//   share   public/og.jpg                  1200 x 630, the link preview (app/layout.tsx)
//   card    assets/card/pilot-card-bg.jpg  1200 x 630, the art a player's card is
//                                          written over (lib/pilot-card-image.tsx)
//   icons   app/icon.png                   256 x 256, the browser tab
//           app/apple-icon.png             180 x 180, an iPhone's home screen
//           app/favicon.ico                16, 32 and 48 px, for older browsers
//
// The two pictures are laid out as web pages and photographed, so they need
// Chrome or Edge (set CHROME_PATH to choose one); the share picture also
// needs a connection, for the title font. The icons are drawn here and need
// neither.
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
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";

const VIOLET = "#b57bff";
const GOLD = "#ffc53d";
const NIGHT = "#06030e";

const PARTS = ["icons", "share", "card"];
const only = process.argv.slice(2);
const stray = only.filter((name) => !PARTS.includes(name));
if (stray.length) throw new Error(`Unknown: ${stray.join(", ")} - choose from ${PARTS.join(", ")}`);
const want = (name) => only.length === 0 || only.includes(name);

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

if (want("icons")) {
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
}

/* ---------- the two pictures ---------- */

if (want("share") || want("card")) {
  /** The homepage cast, left to right: keep in step with CAST in app/page.tsx. */
  const CAST = [
    { id: "rare-deezy-chimp", tint: "#f65ce8", art: "6S4XxUpmuXYEviZart1YqsxuHnHvejhuV4ryHXPuvNkj" },
    { id: "chimp-1of1-kill-boy-tommy", tint: GOLD, art: "6G2rCTRKFj8NNLSV5oGXKwUQqRoS6RbpNBh9rXRHH5XP", lead: true },
    { id: "std-alena-the-wrench", tint: VIOLET, art: "8cTQfRdtSVBovdjRikCVPmH14GJb9BKQQkfpUpZxWoT3" },
  ];

  /** A character's hero cut-out: one file, or the widest of a set (<id>-<width>.webp). */
  const heroPicture = (id) => {
    const dir = "public/chimps/hero";
    if (existsSync(`${dir}/${id}.webp`)) return `/chimps/hero/${id}.webp`;
    const sizes = readdirSync(dir)
      .map((f) => f.match(new RegExp(`^${id}-(\\d+)\\.webp$`)))
      .filter(Boolean)
      .sort((a, b) => b[1] - a[1]);
    if (sizes.length === 0) throw new Error(`No hero picture for ${id} in ${dir} - run scripts/make-chimp-renders.mjs`);
    return `/chimps/hero/${sizes[0][0]}`;
  };

  const W = 1200;
  const H = 630;

  /**
   * What both pictures share: the night sky, and the cast stepping out of
   * slanted frames as on the homepage (.cast in globals.css), closer in. Each
   * picture places and sizes its cast with the --cast-* values.
   */
  const SHARED = /* html */ `<!doctype html>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${NIGHT}; }
  body { position: relative; font-family: "Chakra Petch", sans-serif; color: #f4f0ff; text-transform: uppercase; }

  .sky, .grid, .stars { position: absolute; inset: 0; }
  .grid { background-image:
    linear-gradient(rgba(181, 123, 255, 0.09) 1px, transparent 1px),
    linear-gradient(90deg, rgba(181, 123, 255, 0.09) 1px, transparent 1px);
    background-size: 48px 48px; -webkit-mask-image: radial-gradient(ellipse at 62% 45%, #000 20%, transparent 80%); }
  .stars { background-image:
    radial-gradient(1.5px 1.5px at 20% 30%, rgba(255, 255, 255, 0.9), transparent),
    radial-gradient(1.5px 1.5px at 68% 12%, rgba(255, 255, 255, 0.7), transparent),
    radial-gradient(1.5px 1.5px at 40% 78%, rgba(255, 255, 255, 0.6), transparent),
    radial-gradient(2px 2px at 88% 52%, rgba(255, 255, 255, 0.8), transparent),
    radial-gradient(1.5px 1.5px at 8% 62%, rgba(255, 255, 255, 0.6), transparent);
    background-size: 620px 620px, 480px 480px, 700px 700px, 800px 800px, 520px 520px; }

  .cast { position: absolute; left: var(--cast-left); top: 0; width: var(--cast-width); height: ${H}px; display: flex; isolation: isolate; }
  .slot { position: relative; flex: 1 1 0; min-width: 0; }
  .slot + .slot { margin-left: calc(8px - var(--s)); }
  .frame { position: absolute; inset: var(--cast-frame-top) 0 -60px 0; z-index: 1; filter: drop-shadow(0 0 16px color-mix(in srgb, var(--tint) 55%, transparent)); }
  .slant { position: absolute; inset: 0; overflow: hidden; isolation: isolate; background: #0d0720;
    clip-path: polygon(var(--s) 0, 100% 0, calc(100% - var(--s)) 100%, 0 100%); }
  .slant::after { content: ""; position: absolute; inset: 0; z-index: 2; background: color-mix(in srgb, var(--tint) 75%, transparent);
    clip-path: polygon(evenodd, var(--s) 0, 100% 0, calc(100% - var(--s)) 100%, 0 100%, var(--s) 0,
      calc(var(--s) + 2px) 3px, calc(100% - 4px) 3px, calc(100% - var(--s) - 2px) calc(100% - 3px), 4px calc(100% - 3px), calc(var(--s) + 2px) 3px); }
  .backdrop { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; object-fit: cover; transform: scale(1.25); filter: blur(7px) saturate(1.35) brightness(0.85); }
  .haze { position: absolute; inset: 0; z-index: -1; background:
    radial-gradient(90% 55% at 50% 0%, color-mix(in srgb, var(--tint) 38%, transparent), transparent 70%),
    linear-gradient(180deg, transparent 45%, rgba(6, 3, 14, 0.8) 100%); }
  .figure { position: absolute; left: 50%; bottom: var(--cast-drop); z-index: 3; height: var(--cast-tall); aspect-ratio: 2 / 3; translate: -50% 0;
    filter: drop-shadow(0 14px 14px rgba(6, 3, 14, 0.6)); }
  .slot[data-lead] .figure { z-index: 4; height: var(--cast-lead-tall); bottom: var(--cast-lead-drop); }
  .figure img { width: 100%; height: 100%; object-fit: contain; object-position: 50% 100%; }
  /* the figures sink into the dark at the bottom edge, not cut by it */
  .floor { position: absolute; left: 0; right: 0; bottom: 0; height: 150px; z-index: 5; background: linear-gradient(180deg, transparent, rgba(6, 3, 14, 0.92)); }
</style>`;

  const castHtml = (cast) => `<div class="cast">
  ${cast
    .map(
      (c) => `<div class="slot"${c.lead ? " data-lead" : ""} style="--tint:${c.tint}">
    <div class="frame"><div class="slant"><img class="backdrop" src="/nft-thumbs/${c.art}.webp" /><span class="haze"></span></div></div>
    <div class="figure"><img src="${heroPicture(c.id)}" /></div>
  </div>`,
    )
    .join("\n  ")}
  <div class="floor"></div>
</div>`;

  /** The page says when its pictures (and whatever `first` waits for) are in. */
  const whenReady = (first = "") => `<script>
  window.ready = (async () => {
    ${first}
    await Promise.all([...document.images].map((img) => img.decode()));
    return "ok";
  })().catch((e) => String(e));
</script>`;

  /* the share picture: the cast on the left, the lockup of the header and the homepage on the right */
  const SHARE_PAGE = /* html */ `${SHARED}
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,600;1,700&display=block" />
<style>
  .sky { background:
    radial-gradient(640px 560px at 24% 42%, rgba(139, 92, 246, 0.5), transparent 70%),
    radial-gradient(560px 440px at 100% 0%, rgba(214, 92, 246, 0.3), transparent 68%),
    radial-gradient(620px 380px at 78% 112%, rgba(109, 70, 255, 0.36), transparent 70%); }
  .cast { --s: 44px; --cast-left: 22px; --cast-width: 596px; --cast-frame-top: 112px; --cast-tall: 810px; --cast-drop: -212px; --cast-lead-tall: 890px; --cast-lead-drop: -246px; }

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
${castHtml(CAST)}
<div class="lockup">
  <svg class="crown" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
    <path d="${CROWN}" /><path d="${CROWN_FOLD}" stroke-width="2.4" />
  </svg>
  <div class="title">Astrochimpz</div>
  <div class="sub">Chimp Arena</div>
  <div class="line">Space game on Solana</div>
  <div class="where">astrochimpz.com</div>
</div>
${whenReady(`await document.fonts.load('italic 700 80px "Chakra Petch"');
    await document.fonts.load('600 25px "Chakra Petch"');
    if (!document.fonts.check('italic 700 80px "Chakra Petch"')) return "The title font did not load (fonts.googleapis.com) - check the connection";
    // fit the title to the room beside the cast
    const room = document.querySelector(".lockup").clientWidth;
    const title = document.querySelector(".title");
    title.style.fontSize = Math.floor((80 * room) / title.getBoundingClientRect().width) + "px";`)}`;

  /*
   * The art behind a player's share card. No words: the card's own text
   * (lib/pilot-card-image.tsx) is written over the left, which is kept dark
   * for it. Two of the cast stand on the right, in the gold and the violet
   * frame; they stand for the game, not for the player, whose own character
   * the site does not know.
   */
  const CARD_PAGE = /* html */ `${SHARED}
<style>
  .sky { background:
    radial-gradient(620px 560px at 80% 40%, rgba(139, 92, 246, 0.55), transparent 70%),
    radial-gradient(560px 380px at 24% 50%, rgba(124, 108, 255, 0.34), transparent 72%),
    radial-gradient(520px 420px at 0% 0%, rgba(124, 108, 255, 0.3), transparent 70%),
    radial-gradient(640px 360px at 30% 118%, rgba(109, 70, 255, 0.36), transparent 70%); }
  .grid { -webkit-mask-image: radial-gradient(ellipse at 34% 50%, #000 15%, transparent 78%); }
  .cast { --s: 42px; --cast-left: 734px; --cast-width: 462px; --cast-frame-top: 104px; --cast-tall: 790px; --cast-drop: -206px; --cast-lead-tall: 870px; --cast-lead-drop: -240px; }
  /* the dark the words stand on, fading out before the faces */
  .shade { position: absolute; inset: 0; z-index: 6; background: linear-gradient(90deg, rgba(6, 3, 14, 0.74) 0%, rgba(6, 3, 14, 0.68) 44%, rgba(6, 3, 14, 0.34) 60%, transparent 74%); }
  /* corner marks, as on the site's panels */
  .corner { position: absolute; z-index: 7; width: 30px; height: 30px; border: 3px solid color-mix(in srgb, ${VIOLET} 80%, transparent); }
  .corner.tl { left: 20px; top: 20px; border-right: 0; border-bottom: 0; }
  .corner.tr { right: 20px; top: 20px; border-left: 0; border-bottom: 0; }
  .corner.bl { left: 20px; bottom: 20px; border-right: 0; border-top: 0; }
  .corner.br { right: 20px; bottom: 20px; border-left: 0; border-top: 0; }
</style>
<div class="sky"></div><div class="grid"></div><div class="stars"></div>
${castHtml(CAST.filter((c) => c.id !== "rare-deezy-chimp"))}
<div class="shade"></div>
<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>
${whenReady()}`;

  /* a local server: the pages and the pictures they use */
  const PAGES = { "/share": SHARE_PAGE, "/card": CARD_PAGE };
  const ROOTS = { "/chimps/": resolve("public/chimps"), "/nft-thumbs/": resolve("public/nft-thumbs") };
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (PAGES[path]) return void res.writeHead(200, { "content-type": "text/html" }).end(PAGES[path]);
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
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${join(tmpdir(), `share-art-${PORT}`)}`,
      `--window-size=${W},${H}`,
      "--hide-scrollbars",
      "--disable-extensions",
      "--no-first-run",
      // a headless window that counts as hidden stops drawing after a while
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
      "--disable-features=CalculateNativeWinOcclusion",
      "about:blank",
    ],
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

    async function photograph(path, file, quality) {
      await send("Runtime.evaluate", { expression: "window.ready = undefined" });
      await send("Page.navigate", { url: ORIGIN + path });
      let state;
      for (let i = 0; i < 200 && !state; i++) {
        await sleep(150);
        const r = await send("Runtime.evaluate", { expression: "window.ready", returnByValue: true, awaitPromise: true });
        state = r.result?.result?.value;
      }
      if (state !== "ok") throw new Error(state ?? `The page for ${file} did not load`);
      await sleep(300);
      const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
      await sharp(Buffer.from(shot.result.data, "base64"))
        .resize(W, H, { kernel: "lanczos3" })
        .flatten({ background: NIGHT })
        .jpeg({ quality, mozjpeg: true, chromaSubsampling: "4:4:4" })
        .toFile(file);
      return `${file}, ${(statSync(file).size / 1024).toFixed(0)} KB`;
    }

    if (want("share")) console.log(`share picture: ${await photograph("/share", "public/og.jpg", 88)}`);
    if (want("card")) {
      mkdirSync("assets/card", { recursive: true });
      console.log(`card art: ${await photograph("/card", "assets/card/pilot-card-bg.jpg", 86)}`);
    }
  } finally {
    chrome.kill();
    server.close();
  }
}
