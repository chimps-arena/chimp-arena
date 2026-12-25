import Image from "next/image";
import Link from "next/link";
import { ChimpMint } from "@/components/chimp-mint";
import { RosterPicker } from "@/components/home/roster-picker";
import { loadRoster } from "@/components/home/roster";
import { Lamp, tint } from "@/components/hud";
import { MINT_PRICE_CHIMP } from "@/lib/chain/mint-config";

export const metadata = {
  title: "Mint an Astrochimp NFT",
  description: "Mint an Astrochimp NFT with $CHIMP on Solana. Common and Rare tiers, plus a provably fair bonus One of One every 1,000 mints.",
  alternates: { canonical: "/mint" },
};

// The roster reads the live art list; refresh it hourly.
export const revalidate = 3600;

const CAST = [
  { src: "/home/aria.webp", name: "Aria", pos: "40% 12%" },
  { src: "/home/deezy.webp", name: "Deezy Chimp", pos: "52% 20%" },
  { src: "/home/tommy.webp", name: "Kill Boy Tommy", pos: "50% 20%" },
];

const PERKS = [
  { title: "Yours, on-chain", blurb: "An NFT in your own Solana wallet.", color: "var(--neon)" },
  { title: "Your character in Astroworld", blurb: "Play as it in the 3D world. Coming soon.", color: "var(--accent-3)" },
  { title: "A ticket to the bonus draw", blurb: "One of One, every 1,000 mints.", color: "var(--gold)" },
] as const;

export default async function MintPage() {
  const roster = await loadRoster();

  return (
    <div className="hud mx-auto flex max-w-5xl flex-col gap-14">
      {/* ---------- the bay: the cast, the price, the button ---------- */}
      <section className="hero-floor relative grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <div className="hud-label flex items-center gap-2">
              <Lamp color="var(--good)" live /> Mint bay · open
            </div>
            <h1 className="arena-title metal-text mt-2 pr-2 !text-4xl sm:!text-5xl">Mint an Astrochimp</h1>
            <p className="mt-3 text-muted">
              <span className="gold-text font-bold">{MINT_PRICE_CHIMP.toLocaleString()} $CHIMP</span>. A random Common
              or Rare.
            </p>
          </div>
          <div className="slant-glow">
            <div className="slant-row slant-enter h-[14rem] [--s:18px] sm:h-[20rem] sm:[--s:28px]">
              {CAST.map((c, i) => (
                <div key={c.name} className="slant slant-shine" style={{ ...tint(i === 1 ? "var(--gold)" : "var(--neon)"), "--i": i } as React.CSSProperties}>
                  <Image
                    src={c.src}
                    alt={c.name}
                    fill
                    priority
                    sizes="(min-width: 1024px) 14rem, 34vw"
                    className="panel-art panel-drift"
                    style={{ objectPosition: c.pos }}
                  />
                </div>
              ))}
            </div>
          </div>
          <Link href="/fairness" className="hud-tag w-fit hover:!text-foreground" style={tint("var(--gold)")}>
            ✦ Bonus One of One every 1,000 mints · provably fair ▸
          </Link>
        </div>

        <ChimpMint />
      </section>

      {/* ---------- what you get ---------- */}
      <section className="grid gap-4 md:grid-cols-3">
        {PERKS.map((p) => (
          <div key={p.title} className="hud-panel flex flex-col gap-1 p-5" style={tint(p.color)}>
            <span className="font-bold uppercase tracking-wider" style={{ color: p.color }}>
              {p.title}
            </span>
            <p className="text-sm text-muted">{p.blurb}</p>
          </div>
        ))}
      </section>

      {roster.length > 0 && <RosterPicker roster={roster} title="What you can mint" cta={false} />}
    </div>
  );
}
