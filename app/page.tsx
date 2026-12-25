import Image from "next/image";
import Link from "next/link";
import { Compass, Gem, Hammer, Coins, Play, Trophy, type LucideIcon } from "lucide-react";
import { WalletConnect } from "@/components/wallet-connect";
import { GuestButton } from "@/components/guest-button";
import { ChimpTicker } from "@/components/chimp-ticker";
import { Reveal } from "@/components/reveal";
import { CrewMark, CrownMark } from "@/components/glyphs";
import { Lamp, SectionHeader, tint } from "@/components/hud";
import { CREWS } from "@/lib/game/config";
import { AstroworldBand } from "@/components/home/astroworld-band";
import { Drift } from "@/components/home/drift";
import { HomeRedirect } from "@/components/home/home-redirect";
import { ProofStrip } from "@/components/home/proof-strip";
import { RosterPicker } from "@/components/home/roster-picker";
import { loadRoster } from "@/components/home/roster";
import { WhereWereGoing } from "@/components/home/where-were-going";

// The roster reads the live art list; refresh it hourly (same as /mint).
export const revalidate = 3600;

/**
 * The three characters across the hero, left to right: one from each tier,
 * the One of One in the middle. Each is a picture of the character's game
 * model (scripts/make-chimp-renders.mjs, the HERO list) standing in front of
 * its own NFT art, which is blurred into a backdrop.
 */
const CAST = [
  { id: "rare-deezy-chimp", name: "Deezy Chimp", tier: "Rare", color: "var(--accent-3)", art: "/nft-thumbs/6S4XxUpmuXYEviZart1YqsxuHnHvejhuV4ryHXPuvNkj.webp" },
  { id: "chimp-1of1-kill-boy-tommy", name: "Kill Boy Tommy", tier: "One of One", color: "var(--gold)", art: "/nft-thumbs/6G2rCTRKFj8NNLSV5oGXKwUQqRoS6RbpNBh9rXRHH5XP.webp", lead: true },
  { id: "std-alena-the-wrench", name: "Alena The Wrench", tier: "Common", color: "var(--neon)", art: "/nft-thumbs/8cTQfRdtSVBovdjRikCVPmH14GJb9BKQQkfpUpZxWoT3.webp" },
];

/**
 * The five things you do in Astrochimpz. A pillar links only to something a
 * visitor can use today.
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
    href: "/astroworld",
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
      <section className="hero-floor relative -mt-2 grid items-center gap-10 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-6">
        <Drift className="cast mt-10 h-[17rem] min-w-0 [--s:16px] sm:mt-12 sm:h-[25rem] sm:[--s:30px] lg:mt-8 lg:h-[31rem]">
          {CAST.map((c, i) => (
            <div key={c.id} className="cast-slot" data-lead={c.lead ? "" : undefined} style={{ ...tint(c.color), "--i": i } as React.CSSProperties}>
              <div className="cast-frame">
                <div className="slant slant-shine">
                  <Image src={c.art} alt="" fill sizes="(min-width: 1024px) 14rem, 34vw" className="cast-backdrop" />
                  <span className="cast-haze" />
                </div>
              </div>
              <div className="cast-figure">
                <Image
                  src={`/chimps/hero/${c.id}.webp`}
                  alt={`${c.name}, as a 3D character in Astroworld`}
                  width={960}
                  height={1440}
                  sizes="(min-width: 1024px) 23rem, (min-width: 640px) 17rem, 12rem"
                  loading="eager"
                  fetchPriority={c.lead ? "high" : "auto"}
                />
              </div>
              <div className="cast-plate">
                <span className="cast-plate-tier">{c.tier}</span>
                <span className="cast-plate-name">{c.name}</span>
              </div>
            </div>
          ))}
        </Drift>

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

          {/* the game first; signing in for missions and XP beside it */}
          <div className="flex flex-col items-center gap-2 lg:items-start">
            <span className="cta-glow">
              <Link href="/astroworld" className="hud-btn hud-btn-xl">
                <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Play Astroworld
              </Link>
            </span>
            <span className="hud-label">Beta · free to play · no wallet needed</span>
          </div>
          <WalletConnect redirectTo="/dashboard" quiet beside={<GuestButton redirectTo="/dashboard" />} className="max-lg:[&>div]:justify-center" />
        </div>
      </section>

      <Reveal>
        <ChimpTicker />
      </Reveal>

      {/* ---------- the game, shown ---------- */}
      <Reveal>
        <AstroworldBand />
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
                      {p.href === "/astroworld" ? "Play now ▸" : p.href ? "Open ▸" : "Coming soon"}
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
              <div className="hud-panel group flex h-full flex-col items-center gap-2 p-4 text-center transition duration-200 hover:-translate-y-1 sm:flex-row sm:gap-3 sm:text-left" style={tint(c.color)} title={c.blurb}>
                <div className="shrink-0 transition group-hover:scale-110">
                  <CrewMark slug={c.slug} color={c.color} size={44} />
                </div>
                <div className="min-w-0 text-sm font-bold uppercase leading-tight tracking-wider sm:text-base" style={{ color: c.color }}>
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
