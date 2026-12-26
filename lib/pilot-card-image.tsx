/**
 * Server-only. Draws a player's share card (lib/pilot-card) as a 1200 x 630
 * PNG in the site's look: the words here, written over art drawn ahead of
 * time by scripts/make-share-art.mjs (two of the cast on the right, the left
 * kept dark for the words).
 */
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PilotCard } from "@/lib/pilot-card";

const W = 1200;
const H = 630;
const VIOLET = "#b57bff";
const GOLD = "#ffc53d";
const NIGHT = "#06030e";
const INK = "#f4f0ff";
const MUTED = "#a9a1cc";
const METAL = "linear-gradient(180deg, #ffffff 0%, #ebe4ff 36%, #a394d8 52%, #f3eeff 68%, #bba9f0 100%)";
const GOLD_FILL = "linear-gradient(180deg, #fff3c4 0%, #ffc53d 48%, #e8950c 100%)";

/** The crown of components/glyphs.tsx (CrownMark). */
const CROWN = "M5 11 L14 27 L24 5 L34 27 L43 11 L39 35 H9 Z";
const CROWN_FOLD = "M17 35 L24 21 L31 35";

/** The words keep to the left of the art: the figures start about here. */
const ROOM = 570;

// Read once, when the server starts: none of it depends on the request. Each
// path is spelled out in full so the build packs the file with this route. A
// file that can't be read costs the card its look, never the card itself.
const [headFont, textFont, art] = await Promise.all([
  readFile(join(process.cwd(), "assets/card/ChakraPetch-BoldItalic.ttf")).catch(() => null),
  readFile(join(process.cwd(), "assets/card/ChakraPetch-SemiBold.ttf")).catch(() => null),
  readFile(join(process.cwd(), "assets/card/pilot-card-bg.jpg")).catch(() => null),
]);
const ART = art ? `data:image/jpeg;base64,${art.toString("base64")}` : null;
const FONTS =
  headFont && textFont
    ? [
        { name: "Chakra Petch", data: headFont, weight: 700 as const, style: "italic" as const },
        { name: "Chakra Petch", data: textFont, weight: 600 as const, style: "normal" as const },
      ]
    : undefined;

const HEAD = { fontFamily: "Chakra Petch", fontWeight: 700, fontStyle: "italic" } as const;
const TEXT = { fontFamily: "Chakra Petch", fontWeight: 600 } as const;

/**
 * How wide each letter a handle may hold (A-Z a-z 0-9 _ -) is in the heading
 * font, in thousandths of the type size. Read from the font file's own
 * tables: this drawing engine can't shrink text to fit, so the size has to
 * be worked out before drawing.
 */
const LETTER: Record<string, number> = {
  "0": 652, "1": 382, "2": 574, "3": 603, "4": 579, "5": 606, "6": 622, "7": 522, "8": 638, "9": 627,
  A: 646, B: 670, C: 655, D: 688, E: 606, F: 576, G: 676, H: 698, I: 276, J: 580, K: 651, L: 561, M: 801,
  N: 697, O: 700, P: 646, Q: 700, R: 675, S: 637, T: 584, U: 700, V: 650, W: 879, X: 652, Y: 634, Z: 592,
  a: 575, b: 600, c: 558, d: 602, e: 583, f: 400, g: 602, h: 594, i: 272, j: 287, k: 567, l: 262, m: 861,
  n: 592, o: 592, p: 602, q: 595, r: 409, s: 536, t: 414, u: 591, v: 510, w: 729, x: 528, y: 593, z: 498,
  _: 482, "-": 432,
};

/** The biggest size at which the handle fits on one line. */
function handleSize(handle: string): number {
  const ems = [...handle].reduce((sum, ch) => sum + (LETTER[ch] ?? 880), 0) / 1000;
  // a little room held back: slanted letters lean past their own width
  return Math.min(96, Math.floor((ROOM - 14) / ems));
}

/**
 * The size of the numbers in the row of stats: as big as lets the row end
 * before the art. Letter widths here are a round figure, which is enough for
 * a row of short values.
 */
function statSize(stats: [string, string][]): number {
  for (let size = 42; size > 20; size -= 2) {
    const row = stats.reduce((sum, [label, value]) => sum + Math.max(label.length * 12.5, value.length * size * 0.6) + 44, 0) + (stats.length - 1) * 12;
    if (row <= ROOM) return size;
  }
  return 20;
}

export function pilotCardImage(card: PilotCard): ImageResponse {
  const crewColor = card.crew?.color ?? MUTED;
  const stats: [string, string][] = [
    ["Level", String(card.level)],
    ["Total XP", card.xp.toLocaleString("en-US")],
    ["Rank", card.rankName],
  ];
  const numbers = statSize(stats);
  // The tags under the name: the crew, and a streak once there is one (a zero
  // streak isn't a brag).
  const tags: [string, string][] = [[card.crew ? card.crew.name : "No crew yet", crewColor]];
  if (card.streak > 0) tags.push([`${card.streak}-day streak`, GOLD]);
  // "Debris Field · Score 12,345,678" is a long line: it steps down a size to stay on one.
  const brag = card.mission ? `${card.mission.title} · SCORE ${card.mission.score.toLocaleString("en-US")}` : "";
  const bragType = brag.length > 26 ? { fontSize: 20, letterSpacing: 3.2 } : { fontSize: 24, letterSpacing: 4.4 };

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: NIGHT, color: INK, ...TEXT }}>
        {ART ? (
          // eslint-disable-next-line @next/next/no-img-element -- drawn into a picture, not a page
          <img src={ART} alt="" width={W} height={H} style={{ position: "absolute", left: 0, top: 0, width: W, height: H }} />
        ) : (
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: W,
              height: H,
              display: "flex",
              backgroundImage: "radial-gradient(circle at 80% 40%, rgba(139, 92, 246, 0.5), rgba(6, 3, 14, 0) 60%)",
            }}
          />
        )}

        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: "46px 60px 44px" }}>
          {/* the lockup of the site's header */}
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width={54} height={45} viewBox="0 0 48 40" fill="none" stroke={VIOLET} strokeWidth={3.2} strokeLinejoin="round" strokeLinecap="round">
              <path d={CROWN} />
              <path d={CROWN_FOLD} strokeWidth={2.4} />
            </svg>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", ...HEAD, fontSize: 34, lineHeight: 1, letterSpacing: 2, backgroundImage: METAL, backgroundClip: "text", color: "transparent" }}>
                ASTROCHIMPZ
              </div>
              <div style={{ display: "flex", ...HEAD, marginTop: 5, fontSize: 15, lineHeight: 1, letterSpacing: 5.4, backgroundImage: GOLD_FILL, backgroundClip: "text", color: "transparent" }}>
                CHIMP ARENA
              </div>
            </div>
          </div>

          {/* who, and what they are bragging about */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", maxWidth: ROOM }}>
            <div style={{ display: "flex", ...bragType, lineHeight: 1, whiteSpace: "nowrap" }}>
              {card.mission ? (
                <div style={{ display: "flex" }}>
                  <span style={{ color: VIOLET }}>{`${card.mission.title.toUpperCase()} ·`}</span>
                  <span style={{ color: GOLD, marginLeft: 12 }}>{`SCORE ${card.mission.score.toLocaleString("en-US")}`}</span>
                </div>
              ) : (
                <span style={{ color: VIOLET }}>PILOT CARD</span>
              )}
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 14,
                ...HEAD,
                fontSize: handleSize(card.handle),
                lineHeight: 1.08,
                whiteSpace: "nowrap",
                backgroundImage: METAL,
                backgroundClip: "text",
                color: "transparent",
              }}
            >
              {card.handle}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 18, marginLeft: 6 }}>
              {tags.map(([text, color]) => (
                <div key={text} style={{ display: "flex", padding: "8px 22px", transform: "skewX(-12deg)", border: `2px solid ${color}`, background: "rgba(13, 7, 32, 0.78)" }}>
                  <div style={{ display: "flex", transform: "skewX(12deg)", fontSize: 22, lineHeight: 1.1, letterSpacing: 2.6, color }}>{text.toUpperCase()}</div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <div style={{ display: "flex", gap: 12, marginLeft: 6 }}>
              {stats.map(([label, value]) => (
                <div
                  key={label}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    padding: "12px 20px 11px",
                    transform: "skewX(-12deg)",
                    borderLeft: `3px solid ${GOLD}`,
                    background: "rgba(13, 7, 32, 0.86)",
                    boxShadow: "inset 0 0 0 1px rgba(181, 123, 255, 0.4)",
                  }}
                >
                  <div style={{ display: "flex", transform: "skewX(12deg)", fontSize: 16, lineHeight: 1, letterSpacing: 2.6, color: MUTED }}>{label.toUpperCase()}</div>
                  <div style={{ display: "flex", transform: "skewX(12deg)", ...HEAD, fontSize: numbers, lineHeight: 1, color: GOLD }}>{value}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", fontSize: 21, lineHeight: 1, letterSpacing: 0.6, color: MUTED }}>
              <span>Daily missions on Solana · Play free at</span>
              <span style={{ color: GOLD, marginLeft: 8 }}>astrochimpz.com</span>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: FONTS,
      headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" },
    },
  );
}
