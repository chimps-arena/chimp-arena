"use client";

/**
 * The player's Arena career on screen: Glory, rank and the day's challenges.
 * The rules are in shared/src/glory.ts; this file keeps the career and shows it.
 *
 * Where a career is kept:
 * - "account": on the site, for anyone signed in (wallet or guest account).
 *   The game server reports each match to the site; this page adds the same
 *   match by the same rules straight away so the result shows at once, then
 *   reads the site's copy back, which always wins.
 * - "device": in this browser, for anyone not signed in, and on a deployment
 *   where the site is not keeping Glory yet.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Trophy } from "lucide-react";
import {
  addMatch,
  arenaRank,
  challengeBoard,
  NEW_CAREER,
  type ArenaMatchEnd,
  type Career,
  type MatchReward,
} from "@chimp-arena/shared";

const DEVICE_KEY = "aw.career.v1";

/** The Arena leaderboard as /api/astroworld/leaderboard sends it. */
interface Leader {
  rank: number;
  handle: string;
  glory: number;
  wins: number;
}

export interface LastMatch {
  matchId: string;
  at: number;
  reward: MatchReward;
  /** Where this match's Glory went. "lost": signed in, but the game server could not send it to the account. */
  kept: "account" | "device" | "lost";
}

interface CareerState {
  career: Career;
  source: "account" | "device";
  /** Signed in with a guest account: kept, but not ranked. */
  guest: boolean;
  /** False until the first read has finished (nothing is shown before that). */
  ready: boolean;
  last: LastMatch | null;
}

let state: CareerState = { career: NEW_CAREER, source: "device", guest: false, ready: false, last: null };
const subs = new Set<() => void>();
function set(next: Partial<CareerState>) {
  state = { ...state, ...next };
  subs.forEach((cb) => cb());
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => void subs.delete(cb);
};
const SERVER_STATE: CareerState = state;

export function useCareer(): CareerState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE,
  );
}

const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** Whatever was stored, as a career: anything missing or odd becomes zero. */
function readCareer(raw: unknown): Career {
  if (!raw || typeof raw !== "object") return NEW_CAREER;
  const c = raw as Record<string, unknown>;
  const progress: Record<string, number> = {};
  if (c.progress && typeof c.progress === "object") for (const [k, v] of Object.entries(c.progress as Record<string, unknown>)) progress[k] = count(v);
  return {
    glory: count(c.glory),
    matches: count(c.matches),
    wins: count(c.wins),
    kills: count(c.kills),
    deaths: count(c.deaths),
    bestStreak: count(c.bestStreak),
    bestKills: count(c.bestKills),
    day: typeof c.day === "string" ? c.day : "",
    progress,
    paid: Array.isArray(c.paid) ? c.paid.filter((x): x is string => typeof x === "string") : [],
  };
}

function deviceCareer(): Career {
  try {
    return readCareer(JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "null"));
  } catch {
    return NEW_CAREER;
  }
}

async function accountCareer(): Promise<{ career: Career; guest: boolean } | null> {
  try {
    const res = await fetch("/api/astroworld/career", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { career?: unknown; guest?: boolean };
    return body.career ? { career: readCareer(body.career), guest: body.guest === true } : null;
  } catch {
    return null;
  }
}

let opened = 0;

/** Read the career: from the account when signed in and the site keeps one, else from this device. */
export async function openCareer(loggedIn: boolean): Promise<void> {
  const mine = ++opened;
  const account = loggedIn ? await accountCareer() : null;
  if (mine !== opened) return; // a later call (sign-in changed) has taken over
  if (account) set({ career: account.career, source: "account", guest: account.guest, ready: true });
  else set({ career: deviceCareer(), source: "device", guest: false, ready: true });
}

/**
 * How long after a match the site's copy is read back. The early reads only
 * count if the report has arrived; the last one is after the game server has
 * given up retrying (server/src/report.ts: about 74 s at the very worst), so
 * by then the site's copy is the truth either way.
 */
const READ_BACK_MS = [4_000, 20_000, 80_000];

/** A match has ended (the game server's "matchEnd"). Adds it to the career of the fighter `meId`. */
export function matchEnded(end: ArenaMatchEnd, meId: string): void {
  const line = end.lines[meId];
  if (!line || state.last?.matchId === end.matchId) return; // watching, or told twice
  const reward = addMatch(state.career, { at: end.at, fighters: end.fighters, ...line });
  const last = { matchId: end.matchId, at: Date.now(), reward };

  if (state.source === "device") {
    try {
      localStorage.setItem(DEVICE_KEY, JSON.stringify(reward.career));
    } catch {
      // Private browsing or a full disk: the career lasts until the page closes.
    }
    set({ career: reward.career, last: { ...last, kept: "device" } });
    return;
  }
  if (!end.saved) {
    // Signed in, but the game server did not send this one: show what it was worth, and do not count it.
    set({ last: { ...last, kept: "lost" } });
    return;
  }
  set({ career: reward.career, last: { ...last, kept: "account" } });
  const mine = opened;
  READ_BACK_MS.forEach((wait, i) => {
    setTimeout(async () => {
      const account = await accountCareer();
      if (!account || mine !== opened) return;
      // Early on the report may still be on its way; the last read is the truth either way.
      if (i === READ_BACK_MS.length - 1 || account.career.matches >= state.career.matches) set({ career: account.career, guest: account.guest });
    }, wait);
  });
}

/* --------------------------------- on screen --------------------------------- */

const num = (n: number) => n.toLocaleString("en-US");

function RankBar({ glory, className = "" }: { glory: number; className?: string }) {
  const rank = arenaRank(glory);
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="gh-title text-lg italic text-amber-300">{rank.name}</span>
        <span className="text-xs tabular-nums text-white/70">
          <b className="text-white">{num(glory)}</b> Glory
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.pct)} aria-label={`Progress to ${rank.next ?? "the top rank"}`}>
        <div className="h-full rounded-full bg-[linear-gradient(90deg,#b57bff,#ffc53d)] transition-[width] duration-700" style={{ width: `${rank.pct}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-white/55">{rank.next ? `${num(rank.span - rank.into)} Glory to ${rank.next}` : "Top rank"}</div>
    </div>
  );
}

/** "5h 12m" until the challenges change (midnight UTC). */
function untilTomorrow(now: number): string {
  const mins = Math.max(1, Math.ceil((86_400_000 - (now % 86_400_000)) / 60_000));
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
}

function Challenges({ career, now }: { career: Career; now: number }) {
  return (
    <ul className="grid gap-1.5">
      {challengeBoard(career, now).map(({ challenge, progress, done }) => (
        <li key={challenge.id} className={`flex items-center gap-2 text-xs ${done ? "text-white/50" : "text-white/90"}`}>
          <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${done ? "border-emerald-400 bg-emerald-400/20 text-emerald-300" : "border-white/30"}`}>
            {done && <Check className="h-3 w-3" aria-hidden="true" />}
          </span>
          <span className={`min-w-0 flex-1 truncate ${done ? "line-through" : ""}`}>{challenge.title}</span>
          <span className="tabular-nums text-white/55">
            {progress}/{challenge.goal}
          </span>
          <span className="w-9 text-right font-bold tabular-nums text-amber-300">+{challenge.glory}</span>
        </li>
      ))}
    </ul>
  );
}

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

function useLeaders(): Leader[] | null {
  const [leaders, setLeaders] = useState<Leader[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/astroworld/leaderboard", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { fighters?: Leader[] | null } | null) => {
        if (live && body?.fighters) setLeaders(body.fighters.slice(0, 5));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return leaders;
}

/** Where the career is kept, in one line, and what to do about it. */
function keptNote(source: CareerState["source"], guest: boolean): string {
  if (source === "device") return "Kept on this device. Sign in to keep it everywhere and get on the leaderboard.";
  if (guest) return "Guest account: connect a wallet to get on the leaderboard.";
  return "Kept with your account.";
}

/** The front door's career panel: rank, today's challenges, the top of the leaderboard. */
export function CareerPanel({ className = "" }: { className?: string }) {
  const { career, source, guest, ready } = useCareer();
  const now = useNow(30_000);
  const leaders = useLeaders();
  if (!ready) return null;
  return (
    <aside className={`gh-panel pointer-events-auto px-4 py-3.5 text-white ${className}`} aria-label="Your Arena career">
      <div className="gh-label text-fuchsia-300">Arena rank</div>
      <RankBar glory={career.glory} className="mt-1" />
      {career.matches > 0 && (
        <div className="mt-2 flex gap-4 text-[11px] text-white/60">
          <span>
            <b className="text-white">{num(career.matches)}</b> match{career.matches === 1 ? "" : "es"}
          </span>
          <span>
            <b className="text-white">{num(career.wins)}</b> win{career.wins === 1 ? "" : "s"}
          </span>
          <span>
            <b className="text-white">{num(career.kills)}</b> kills
          </span>
          <span>
            best run <b className="text-white">{career.bestStreak}</b>
          </span>
        </div>
      )}

      <div className="mt-3.5 flex items-baseline justify-between border-t border-white/10 pt-3">
        <span className="gh-label text-fuchsia-300">Today&apos;s challenges</span>
        <span className="text-[10px] text-white/45">new in {untilTomorrow(now)}</span>
      </div>
      <div className="mt-2">
        <Challenges career={career} now={now} />
      </div>

      {leaders && leaders.length > 0 && (
        <>
          <div className="gh-label mt-3.5 border-t border-white/10 pt-3 text-fuchsia-300">Top fighters</div>
          <ol className="mt-1.5 grid gap-1 text-xs">
            {leaders.map((l) => (
              <li key={l.rank} className="flex items-center gap-2">
                <span className="w-4 tabular-nums text-white/45">{l.rank}</span>
                <span className="min-w-0 flex-1 truncate">{l.handle}</span>
                <span className="text-white/45">{arenaRank(l.glory).name}</span>
                <span className="w-14 text-right font-bold tabular-nums text-amber-300">{num(l.glory)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <p className="mt-3 text-[11px] leading-snug text-white/45">{keptNote(source, guest)}</p>
    </aside>
  );
}

/** The front door on a small screen: the rank in one strip. */
export function CareerStrip({ className = "" }: { className?: string }) {
  const { career, ready } = useCareer();
  const now = useNow(60_000);
  if (!ready) return null;
  const rank = arenaRank(career.glory);
  const board = challengeBoard(career, now);
  return (
    <div className={`flex items-center gap-2 text-xs text-white/70 ${className}`}>
      <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
      <b className="text-amber-300">{rank.name}</b>
      <span className="tabular-nums">{num(career.glory)} Glory</span>
      <span className="text-white/35">·</span>
      <span>
        Today&apos;s challenges {board.filter((b) => b.done).length}/{board.length}
      </span>
    </div>
  );
}

/** How long after a match its Glory stays on the results card. */
const SHOWN_FOR_MS = 30_000;

/** On the results card: what the match just played was worth. */
export function GloryEarned({ now, className = "" }: { now: number; className?: string }) {
  const { last, career, source, guest } = useCareer();
  if (!last || now - last.at > SHOWN_FOR_MS) return null;
  const { reward, kept } = last;
  const rankedUp = reward.rankAfter.index > reward.rankBefore.index;
  // A match that was not saved does not move the bar.
  const glory = kept === "lost" ? career.glory : reward.career.glory;
  return (
    <div className={`mx-auto mt-3 w-full max-w-xs rounded-lg border border-amber-400/40 bg-black/35 px-3 py-2.5 text-left short:mt-2 short:max-w-none short:py-1.5 ${className}`}>
      {reward.earned > 0 ? (
        <>
          <div className="flex items-baseline justify-between">
            <span className="gh-label text-amber-300">Glory earned</span>
            <span className="gh-title text-2xl italic text-amber-300">+{num(reward.earned)}</span>
          </div>
          {/* two to a row on a short screen */}
          <ul className="mt-1 grid gap-0.5 text-xs text-white/75 short:grid-cols-2 short:gap-x-4 short:text-[11px]">
            {reward.lines.map((l) => (
              <li key={l.label} className="flex justify-between gap-3">
                <span>{l.label}</span>
                <span className="tabular-nums">+{l.glory}</span>
              </li>
            ))}
            {reward.completed.map((c) => (
              <li key={c.id} className="flex justify-between gap-3 font-semibold text-emerald-300 short:col-span-2">
                <span className="min-w-0 truncate">Daily challenge: {c.title}</span>
                <span className="tabular-nums">+{c.glory}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="text-xs text-white/75">
          <span className="gh-label block text-amber-300">No Glory this time</span>
          Get a kill in a match to earn some.
        </div>
      )}
      {rankedUp && kept !== "lost" && (
        <div className="mt-2 rounded-md bg-amber-400/15 px-2 py-1 text-center text-xs font-bold text-amber-200 short:mt-1 short:py-0.5">
          Rank up: you are now {/^[AEIOU]/.test(reward.rankAfter.name) ? "an" : "a"} {reward.rankAfter.name}
        </div>
      )}
      <RankBar glory={glory} className="mt-2 border-t border-white/10 pt-2 short:mt-1 short:pt-1" />
      {/* on a short screen there is only room for the note that matters */}
      <p className={`mt-1.5 text-[10px] leading-snug text-white/45 short:mt-0.5 ${kept === "account" && !guest ? "short:hidden" : ""}`}>
        {kept === "lost" ? "This match could not be saved to your account, so it does not count." : keptNote(source, guest)}
      </p>
    </div>
  );
}
