import Image from "next/image";
import Link from "next/link";
import { Compass, Gem, Hammer, Coins, Trophy, type LucideIcon } from "lucide-react";
import { WalletConnect } from "@/components/wallet-connect";
import { GuestButton } from "@/components/guest-button";
import { ChimpTicker } from "@/components/chimp-ticker";
import { Reveal } from "@/components/reveal";
import { CrewMark, CrownMark } from "@/components/glyphs";
import { Lamp, SectionHeader, tint } from "@/components/hud";
import { CREWS } from "@/lib/game/config";
import { HomeRedirect } from "@/components/home/home-redirect";
import { ProofStrip } from "@/components/home/proof-strip";
import { RosterPicker } from "@/components/home/roster-picker";
import { loadRoster } from "@/components/home/roster";
import { WhereWereGoing } from "@/components/home/where-were-going";

// The roster reads the live art list; refresh it hourly (same as /mint).
export const revalidate = 3600;

/** The three characters across the hero, left to right. */
const CAST = [
  { src: "/home/alena.webp", name: "Alena The Wrench", pos: "50% 22%" },
  { src: "/home/deezy.webp", name: "Deezy Chimp", pos: "52% 20%" },
  { src: "/home/aria.webp", name: "Aria", pos: "40% 12%" },
];

/**
 * The five things you do in Astrochimpz. A pillar links only to something a
 * visitor can use today; Explore (Astroworld) is still being built, so it
 * says so and goes nowhere yet.
 */
const PILLARS: {
  title: string;
  blurb: string;
  href?: string;
  art: string;
  pos: string;
  icon: LucideIcon;
  color: string;
}[] = [
  {
    title: "Explore",
    blurb: "Astroworld: a live 3D world to walk as your Astrochimp.",
    art: "/home/tommy.webp",
    pos: "50% 20%",
    icon: Compass,
    color: "var(--gold)",
  },
  {
    title: "Mine",
    blurb: "Dig for Gold, Palladium, Cobalt and Void Crystal.",
    href: "/missions/mining",
    art: "/home/atisha.webp",
    pos: "50% 18%",
    icon: Gem,
    color: "var(--neon)",
  },
  {
    title: "Build",
    blurb: "Own a plot in the Belt, the Core and beyond.",
    href: "/market",
    art: "/home/dave.webp",
    pos: "50% 18%",
    icon: Hammer,
    color: "var(--gold)",
  },
  {
    title: "Trade",
    blurb: "Buy and sell property and resources for $CHIMP.",
    href: "/market/resources",
    art: "/home/joe.webp",
    pos: "50% 18%",
    icon: Coins,
    color: "var(--gold)",
  },
  {
    title: "Compete",
    blurb: "Daily mini-games for XP. Lift your crew up the board.",
    href: "/leaderboard",
    art: "/home/rambo.webp",
    pos: "50% 22%",
    icon: Trophy,
    color: "var(--gold)",
  },
];

export default async function Home() {
  const roster = await loadRoster();

  return (
    <div className="hud flex flex-col gap-16 pb-8 sm:gap-24">
      <HomeRedirect />

      {/* ---------- hero: the cast on the left, the lockup on the right ---------- */}
      <section className="hero-floor relative -mt-2 grid items-center gap-8 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-6">
        <div className="slant-glow min-w-0">
          <div className="slant-row slant-enter h-[15.5rem] [--s:18px] sm:h-[24rem] sm:[--s:34px] lg:h-[31rem]">
            {CAST.map((c, i) => (
              <div key={c.name} className="slant slant-shine" style={{ ...tint(i === 1 ? "var(--gold)" : "var(--neon)"), "--i": i } as React.CSSProperties}>
                <Image
                  src={c.src}
                  alt={c.name}
                  fill
                  priority
                  sizes="(min-width: 1024px) 22vw, 40vw"
                  className="panel-art panel-drift"
                  style={{ objectPosition: c.pos }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 z-[1] h-1/4"
                  style={{ background: "linear-gradient(180deg, transparent, color-mix(in srgb, var(--background) 80%, transparent))" }}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 flex-col items-center gap-4 text-center lg:items-start lg:text-left">
          <span className="hud-label flex items-center gap-2">
            <Lamp color="var(--good)" live /> $CHIMP live on Solana
          </span>
          <div className="flex flex-col items-center gap-1 lg:items-start">
            <CrownMark size={64} className="crown-pulse text-[color:var(--neon)]" />
            <h1 className="arena-title metal-text !text-[2.5rem] !leading-none sm:!text-6xl lg:!text-[3.4rem] xl:!text-6xl">
              Astrochimpz
            </h1>
            <div className="arena-title gold-text text-xl tracking-[0.3em] sm:text-2xl">Chimp Arena</div>
          </div>
          <ul className="hud-label flex flex-wrap justify-center gap-x-3 gap-y-1 !text-foreground lg:justify-start">
            {PILLARS.map((p, i) => (
              <li key={p.title} className="flex items-center gap-3">
                {i > 0 && <span className="text-[color:var(--neon)]" aria-hidden="true">•</span>}
                {p.title}
              </li>
            ))}
          </ul>
          <p className="max-w-prose text-muted">
            Play daily. Earn XP. Lift your crew. Powered by <span className="text-foreground">$CHIMP</span>.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            <WalletConnect redirectTo="/dashboard" className="max-lg:[&>div]:justify-center" />
            <GuestButton redirectTo="/dashboard" />
          </div>
        </div>
      </section>

      <Reveal>
        <ChimpTicker />
      </Reveal>

      {/* ---------- the five pillars ---------- */}
      <section className="flex flex-col gap-6">
        <Reveal>
          <SectionHeader title="5 ways to play" />
        </Reveal>
        <Reveal>
          <div className="rail slant-glow -mx-4 gap-3 px-4 pb-2 [--s:22px] lg:mx-0 lg:gap-0 lg:overflow-visible lg:px-0 lg:[--gap:8px]">
            {PILLARS.map((p, i) => {
              const Icon = p.icon;
              const inner = (
                <>
                  <Image src={p.art} alt="" fill sizes="(min-width: 1024px) 20vw, 16rem" className="panel-art" style={{ objectPosition: p.pos }} />
                  <span className="pillar-scrim" />
                  <span className="relative z-[1] mt-auto flex flex-col gap-1.5 p-4 pb-5 pr-8 lg:pl-5">
                    <span className="flex items-center gap-3">
                      <span className="icon-ring" style={tint(p.color)}>
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="arena-title text-2xl">{p.title}</span>
                    </span>
                    <span className="pillar-blurb text-sm text-muted">{p.blurb}</span>
                    <span className="hud-label" style={{ color: p.href ? "var(--gold)" : "var(--neon)" }}>
                      {p.href ? "Open ▸" : "Coming soon"}
                    </span>
                  </span>
                </>
              );
              const cls = `pillar slant flex h-[19rem] w-[14rem] flex-col lg:h-[22rem] lg:w-auto lg:flex-1 ${i > 0 ? "lg:ml-[calc(var(--gap)-var(--s))]" : ""}`;
              return p.href ? (
                <Link key={p.title} href={p.href} className={cls} style={{ ...tint(p.color), "--s": "inherit" } as React.CSSProperties}>
                  {inner}
                </Link>
              ) : (
                <div key={p.title} className={cls} style={{ ...tint(p.color), "--s": "inherit" } as React.CSSProperties}>
                  {inner}
                </div>
              );
            })}
          </div>
        </Reveal>
      </section>

      {/* ---------- the roster ---------- */}
      {roster.length > 0 && (
        <Reveal>
          <RosterPicker roster={roster} />
        </Reveal>
      )}

      {/* ---------- social proof: live counts, listings, receipts ---------- */}
      <ProofStrip />

      {/* ---------- roadmap + launch sign-up ---------- */}
      <WhereWereGoing />

      {/* ---------- crews ---------- */}
      <section>
        <Reveal>
          <SectionHeader title="Pick your crew" aside="your XP lifts your crew" />
        </Reveal>
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {CREWS.map((c, i) => (
            <Reveal key={c.slug} delay={i * 0.06}>
              <div className="hud-panel group flex h-full items-center gap-3 p-4 transition duration-200 hover:-translate-y-1" style={tint(c.color)} title={c.blurb}>
                <div className="shrink-0 transition group-hover:scale-110">
                  <CrewMark slug={c.slug} color={c.color} size={44} />
                </div>
                <div className="min-w-0 font-bold uppercase tracking-wider" style={{ color: c.color }}>
                  {c.name}
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
    </div>
  );
}
