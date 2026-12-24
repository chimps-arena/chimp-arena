"use client";

import Link from "next/link";
import { Trophy, Users, PiggyBank, Building2, Sparkles, Zap, Flame, Coins, type LucideIcon } from "lucide-react";
import { useSession } from "@/components/session-provider";
import { Reveal } from "@/components/reveal";
import { WalletConnect } from "@/components/wallet-connect";
import { XpBar } from "@/components/xp-bar";
import { CrewBadge } from "@/components/crew-badge";
import { HandleEditor } from "@/components/handle-editor";
import { DevnetFaucet } from "@/components/devnet-faucet";
import { MissionCard } from "@/components/mission-card";
import { StreakCard } from "@/components/streak-card";
import { RankCard } from "@/components/rank-card";
import { GuestButton } from "@/components/guest-button";
import { NewPilotChecklist, TodaysOrders } from "@/components/growth/todays-orders";
import { CrownMark } from "@/components/glyphs";
import { Lamp, SectionHeader, tint } from "@/components/hud";

const GO_TO: { href: string; icon: LucideIcon; color: string; title: string }[] = [
  { href: "/leaderboard", icon: Trophy, color: "var(--gold)", title: "Leaderboards" },
  { href: "/crews", icon: Users, color: "var(--accent-3)", title: "Crews" },
  { href: "/bank", icon: PiggyBank, color: "var(--gold)", title: "Safu Bank" },
  { href: "/market", icon: Building2, color: "var(--accent-4)", title: "Market" },
  { href: "/mint", icon: Sparkles, color: "var(--neon)", title: "Mint" },
];

export default function DashboardPage() {
  const { me, loading, refresh } = useSession();

  if (loading) return <Loading />;

  if (!me?.player) {
    return (
      <div className="hud">
        <div className="hud-panel hud-panel-hot mx-auto mt-10 flex max-w-md flex-col items-center p-8 text-center">
          <CrownMark size={64} className="crown-pulse text-[color:var(--neon)]" />
          <h1 className="arena-title metal-text mt-4 pr-2 !text-4xl">Enter the Arena</h1>
          <p className="mt-3 text-sm text-muted">Connect a wallet, or jump in as a guest.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <WalletConnect redirectTo="/dashboard" />
            <GuestButton redirectTo="/dashboard" />
          </div>
        </div>
      </div>
    );
  }

  const { player, crew, today, streak, rank, rename } = me;
  const playable = today.missions.filter((m) => !m.def.comingSoon);
  const missionsDone = playable.filter((m) => m.completed).length;

  return (
    <div className="hud flex flex-col gap-10">
      {/* ---------- pilot bar: who you are, your level, your numbers ---------- */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <div className="hud-label flex items-center gap-2">
              <Lamp color="var(--good)" live /> Mission Control
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <HandleEditor
                current={player.handle}
                freeUntil={rename.freeUntil}
                nextAvailableAt={rename.nextAvailableAt}
                priceChimp={rename.priceChimp}
                onSaved={refresh}
              />
              <CrewBadge crew={crew} />
            </div>
            <div className="mt-2 empty:hidden">
              <DevnetFaucet />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Chip icon={Zap} color="var(--gold)" value={`+${today.xpEarnedToday.toLocaleString()}`} label="XP today" />
            <Chip icon={Flame} color="var(--accent-3)" value={String(streak.count)} label={streak.count === 1 ? "day streak" : "days streak"} />
            <Chip icon={Coins} color="var(--neon)" value={player.gold.toLocaleString()} label="Gold" />
          </div>
        </div>

        {/* XP is rank only: it drives level, crew score and streak, and never converts to a token */}
        <div title="XP drives your level, your crew's score and your streak. It doesn't convert to a token.">
          <XpBar xp={player.xp} compact />
        </div>

        {!crew && (
          <Link href="/crews" className="hud-tag w-fit hover:!text-foreground" style={tint("var(--gold)")}>
            No crew yet, so your XP isn&apos;t counting. Pick a crew ▸
          </Link>
        )}
      </section>

      {/* ---------- what to do now (devlog #30) ---------- */}
      <TodaysOrders me={me} />

      {/* ---------- missions ---------- */}
      <section className="flex flex-col gap-5">
        <SectionHeader title="Daily missions" aside={`${missionsDone}/${playable.length} cleared`} />
        <div className={`grid gap-4 sm:grid-cols-2 ${today.missions.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          {today.missions.map((m) => (
            <MissionCard key={m.def.slug} status={m} />
          ))}
        </div>
      </section>

      <NewPilotChecklist me={me} />

      {/* ---------- status ---------- */}
      <div className="grid gap-4 sm:grid-cols-2">
        <StreakCard streak={streak} />
        <RankCard rank={rank} />
      </div>

      {/* ---------- the rest of the site ---------- */}
      <section className="flex flex-col gap-5">
        <SectionHeader title="Go to" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {GO_TO.map((q, i) => {
            const Icon = q.icon;
            return (
              <Reveal key={q.href} delay={i * 0.04}>
                <Link href={q.href} className="hud-panel lift flex h-full items-center gap-3 p-4" style={tint(q.color)}>
                  <span className="icon-ring !h-9 !w-9">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 text-sm font-bold uppercase tracking-wider">{q.title}</span>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Chip({ icon: Icon, color, value, label }: { icon: LucideIcon; color: string; value: string; label: string }) {
  return (
    <div className="stat-chip" style={tint(color)}>
      <Icon aria-hidden="true" />
      <div className="leading-tight">
        <div className="hud-value text-base">{value}</div>
        <div className="hud-label !text-[0.58rem]">{label}</div>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="hud flex flex-col gap-4">
      <div className="hud-panel h-40 animate-pulse" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="hud-panel h-52 animate-pulse" />
        <div className="hud-panel h-52 animate-pulse" />
        <div className="hud-panel h-52 animate-pulse" />
        <div className="hud-panel h-52 animate-pulse" />
      </div>
    </div>
  );
}
