import type { ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PageHeader, SectionHeader } from "@/components/hud";
import { DEVLOG_COOKIE, tokenValid } from "@/lib/devlog";
import { daysBefore } from "@/lib/analytics/days";
import { loadAnalytics, type Board, type Income, type IncomeLine, type Period, type WeekLeaders } from "@/lib/analytics/stats";

/**
 * Analytics, for the team (devlog #20): visitors, players, games played, NFT
 * sales, the week's leaders, the $CHIMP paid to Astro Corp, and beta feedback,
 * all from the site's own tables (lib/analytics/stats.ts). Behind the dev
 * log's PIN: it lives under /devlog so the same unlock opens it.
 *
 * The share worked out beside the income has no rate in this code (the repo
 * is public): it comes from ?share= on this page, or from
 * INCOME_SHARE_PERCENT in the host's settings.
 */
export const dynamic = "force-dynamic";
/** Some forty short reads, all at once: quick, but give a slow database room before the page gives up. */
export const maxDuration = 30;

export const metadata = {
  title: "Analytics",
  robots: { index: false, follow: false },
};

const n = (v: number) => v.toLocaleString("en-US");
/** "1 email sign-up", "2 email sign-ups". */
const plural = (count: number, thing: string) => `${n(count)} ${thing}${count === 1 ? "" : "s"}`;
/** Whole $CHIMP; the odd fraction (a mining tool's price, a share of a small sale) to two places. */
const chimp = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: Number.isInteger(v) ? 0 : 2 });
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const weekday = (day: string) => asDate(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayMonth = (day: string) => asDate(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (month: string) => asDate(`${month}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
/** "22 Dec to 28 Dec" for the week that starts on `monday`. */
const weekSpan = (monday: string) => `${dayMonth(monday)} to ${dayMonth(daysBefore(monday, -6))}`;

/** A percentage above 0 and up to 100, or null. */
function percent(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 && v <= 100 ? v : null;
}

const field = "border border-border bg-surface-2/50 px-3 py-2 text-sm";

/** In place of a section whose numbers could not be read. */
function NotAvailable() {
  return <div className="hud-panel p-5 text-sm text-muted">Not available right now.</div>;
}

/** What a section's numbers do and do not count, in plain words. */
function Note({ children }: { children: ReactNode }) {
  return <p className="max-w-4xl text-xs text-muted">{children}</p>;
}

interface Line {
  label: string;
  /** One line saying what the number counts. */
  note: string;
  /** Null: this line could not be read. */
  values: Period | null;
  show?: (v: number) => string;
}

/**
 * Rows of "today, last 7 days, last 30 days, all time". On a phone the four
 * numbers stay on screen: the headings lose their "Last", the numbers are a
 * size smaller and the words beside them wrap.
 */
function PeriodTable({ lines, first = "Today" }: { lines: Line[]; first?: string }) {
  return (
    <div className="hud-panel overflow-x-auto p-3 sm:p-5">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="pb-2 align-bottom font-normal">What</th>
            {[first, "Last 7 days", "Last 30 days", "All time"].map((h) => (
              <th key={h} className="pb-2 pl-2 text-right align-bottom font-normal sm:pl-4">
                {h.startsWith("Last ") ? (
                  <>
                    <span className="hidden sm:inline">Last </span>
                    {h.slice(5)}
                  </>
                ) : (
                  h
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.label} className="border-t border-border align-top">
              <td className="py-2">
                <div>{l.label}</div>
                <div className="text-xs text-muted">{l.note}</div>
              </td>
              {l.values === null ? (
                <td colSpan={4} className="py-2 pl-2 text-right text-muted sm:pl-4">
                  not available
                </td>
              ) : (
                [l.values.today, l.values.week, l.values.month, l.values.all].map((v, i) => (
                  <td key={i} className="mono whitespace-nowrap py-2 pl-2 text-right text-xs sm:pl-4 sm:text-sm">
                    {(l.show ?? n)(v)}
                  </td>
                ))
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BoardList({ board }: { board: Board }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="hud-label">{board.title}</div>
      <div className="text-xs text-muted">{board.unit}</div>
      {board.top === null ? (
        <p className="text-sm text-muted">not available</p>
      ) : board.top.length === 0 ? (
        <p className="text-sm text-muted">Nobody yet.</p>
      ) : (
        <ol className="flex flex-col text-sm">
          {board.top.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 border-t border-border py-1">
              <span className="min-w-0 truncate">
                <span className="mono text-muted">{i + 1}.</span> {l.handle}
              </span>
              <span className="mono shrink-0">{n(l.value)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function WeekPanel({ label, week }: { label: string; week: WeekLeaders }) {
  return (
    <div className="hud-panel flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold uppercase">{label}</h3>
        <span className="mono text-xs text-muted">
          {dayMonth(week.weekStart)} to {dayMonth(week.lastDay)}
        </span>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {week.boards.map((b) => (
          <BoardList key={b.title} board={b} />
        ))}
      </div>
    </div>
  );
}

/** $CHIMP paid to Astro Corp, one row per week or month, with a share of it beside it when a rate is given. */
function IncomeTable({ heading, rows, name, total, rate }: { heading: string; rows: IncomeLine[]; name: (key: string, i: number) => string; total?: IncomeLine; rate: number | null }) {
  const cell = "mono py-2 pl-4 text-right";
  const row = (label: string, r: IncomeLine, strong = false) => (
    <tr key={label} className={`border-t border-border ${strong ? "font-bold" : ""}`}>
      <td className="whitespace-nowrap py-2">{label}</td>
      <td className={cell}>{chimp(r.mints)}</td>
      <td className={cell}>{chimp(r.properties)}</td>
      <td className={cell}>{chimp(r.renames)}</td>
      <td className={cell}>{chimp(r.mining)}</td>
      <td className={cell}>{r.affiliates > 0 ? `-${chimp(r.affiliates)}` : "0"}</td>
      <td className={`${cell} font-bold`}>{chimp(r.total)}</td>
      {rate !== null && <td className={`${cell} font-bold text-[color:var(--hud-amber)]`}>{chimp((r.total * rate) / 100)}</td>}
    </tr>
  );
  return (
    <div className="hud-panel overflow-x-auto p-5">
      <div className="hud-label">{heading}</div>
      <table className="mt-2 w-full min-w-[46rem] text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="pb-2 align-bottom font-normal">$CHIMP</th>
            {["Astrochimp mints", "Property sales", "Name changes", "Mining", "Paid to affiliates", "To Astro Corp"].map((h) => (
              <th key={h} className="pb-2 pl-4 text-right align-bottom font-normal">
                {h}
              </th>
            ))}
            {rate !== null && <th className="pb-2 pl-4 text-right align-bottom font-normal">Share at {rate}%</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => row(name(r.key, i), r))}
          {total && row("All time", total, true)}
        </tbody>
      </table>
    </div>
  );
}

function IncomeShare({ income, rate }: { income: Income | null; rate: number | null }) {
  return (
    <section id="share" className="flex scroll-mt-24 flex-col gap-4">
      <SectionHeader title="$CHIMP to Astro Corp · share to send" />
      <div className="hud-panel flex flex-col gap-3 p-5 text-sm">
        <p>
          The site does not set a share of this aside, send one, or keep a record of one: nothing in its code moves it or names a rate. What it does keep is every sale. The tables below add up the $CHIMP
          those sales paid to Astro Corp, week by week and month by month, so a share can be worked out and sent by hand.
        </p>
        <form method="get" action="/devlog/analytics#share" className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Share to send, in percent
            <input name="share" type="number" min="0.01" max="100" step="0.01" inputMode="decimal" defaultValue={rate ?? ""} className={`${field} w-32`} />
          </label>
          <button className="hud-btn hud-btn-ghost !py-2 !text-[0.7rem]">Show the share</button>
        </form>
        {rate === null && (
          <p className="text-xs text-muted">
            The percentage is not written in the site&apos;s code, because the code is public. Type it here to add a column with the amount to send, or set INCOME_SHARE_PERCENT in the site&apos;s settings on
            Vercel to show it every time.
          </p>
        )}
      </div>
      {income === null ? (
        <NotAvailable />
      ) : (
        <>
          <IncomeTable heading="Week by week (Monday to Sunday, UTC)" rows={income.weeks} name={(key, i) => `${i === 0 ? "This week" : i === 1 ? "Last week" : "Week of"} ${weekSpan(key)}`} rate={rate} />
          <IncomeTable heading="Month by month" rows={income.months} name={(key) => monthName(key)} total={income.all} rate={rate} />
        </>
      )}
      <Note>
        <span className="sm:hidden">On a phone, slide the tables sideways to see every column. </span>
        Counted: Astrochimp mints at the mint price of the day, first sales of properties at their list price, paid name changes, and mining permits and tools. The part of a price a buyer paid straight to an
        affiliate is taken off, because it never reached Astro Corp. Not counted, because the site keeps no record of them: the 3% fee on property resales between players, and any $CHIMP sent to Astro Corp
        outside a purchase on the site. The amounts are worked out from each sale and its price, not read from the wallet itself. Checked against the wallet&apos;s own history up to 27 November 2026: every
        recorded sale matched its payment, and the wallet had received about 2% more than these tables add up to, from early payments in September and October 2026 that have no sale record and from resale
        fees. Treat the wallet as the final word.
      </Note>
    </section>
  );
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ share?: string | string[] }> }) {
  // The same lock as the dev log. Its cookie is scoped to /devlog, which this page is under.
  if (!tokenValid((await cookies()).get(DEVLOG_COOKIE)?.value)) redirect("/devlog");

  const params = await searchParams;
  const rate = percent(typeof params.share === "string" ? params.share : undefined) ?? percent(process.env.INCOME_SHARE_PERCENT);
  const a = await loadAnalytics();
  const { visitors, players, games, mints, properties, leaders, feedback, growth } = a;
  const dash = "–";

  return (
    <div className="hud mx-auto flex max-w-6xl flex-col gap-8">
      <PageHeader
        kicker="Team only · numbers"
        title="Analytics"
        blurb="Visitors, players, games played, NFT sales, the week's leaders and the $CHIMP paid to Astro Corp, from the site's own records. Read fresh each time this page opens."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/devlog/feedback" className="hud-btn hud-btn-ghost !py-2 !text-[0.7rem]">
            Beta feedback
          </Link>
          <Link href="/devlog" className="hud-btn hud-btn-ghost !py-2 !text-[0.7rem]">
            Back to the dev log
          </Link>
        </div>
      </PageHeader>

      <Note>
        Every day here is a UTC day, and today is {weekday(a.today)}. &ldquo;Last 7 days&rdquo; is today and the six days before it; &ldquo;last 30 days&rdquo; is today and the 29 before it.
      </Note>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Visitors" />
        {visitors === null ? (
          <NotAvailable />
        ) : !visitors.counting ? (
          <div className="hud-panel p-5 text-sm text-muted">Visitor counting starts once migration 0050 (site visits) has been run in Supabase. Until then there is nowhere to count into.</div>
        ) : (
          <PeriodTable lines={[{ label: "Visitors", note: "Browsers that opened the site, one per browser per day.", values: visitors.counts }]} />
        )}
        <Note>
          Counted by the site itself, without cookies and without keeping IP addresses. Bots, the team&apos;s own pages (the dev log, admin) and test copies of the site are left out. Someone who comes back on
          another day is counted again, because the code that tells visitors apart is replaced every day: the 7-day and 30-day figures add the days together and are not the number of different people.
        </Note>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Players" />
        {players === null ? (
          <NotAvailable />
        ) : (
          <>
            <PeriodTable
              lines={[
                { label: "New wallet accounts", note: "Accounts made by signing in with a wallet, or by buying with a wallet that had never signed in.", values: players.wallets },
                { label: "New guest accounts", note: "Accounts made with the play-as-guest button. They are free to make and do not rank.", values: players.guests },
              ]}
            />
            <Note>
              {n(players.wallets.all + players.guests.all)} accounts in all. {n(players.seenWeek)} of them were last seen in the last 7 days and {n(players.seenMonth)} in the last 30 days: seen means they signed
              in or earned XP.
            </Note>
          </>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Games played" />
        {games === null ? (
          <NotAvailable />
        ) : (
          <PeriodTable
            lines={[
              ...games.missions.map((m) => ({
                label: m.offline ? `${m.title} (offline for now)` : m.title,
                note: "Players who finished it, one per player per day.",
                values: m.counts,
              })),
              { label: "All mission games", note: "The games above added together.", values: games.missionsTotal },
              { label: "Astroworld Arena matches", note: "Matches that ended with at least one signed-in fighter. A match counts once, however many fought in it.", values: games.arena?.matches ?? null },
              { label: "Astroworld Arena fighters", note: "Signed-in fighters who finished a match: one for each fighter in each match.", values: games.arena?.results ?? null },
            ]}
          />
        )}
        <Note>
          A mission game keeps one result per player per day: playing it again the same day only replaces the score, so these are players per day, not every single play. An Arena match played only by visitors
          who were not signed in is not recorded.
        </Note>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="NFTs minted" />
        {mints === null ? (
          <NotAvailable />
        ) : (
          <PeriodTable
            lines={[
              { label: "Astrochimps minted", note: "Astrochimp NFTs bought with $CHIMP and delivered to the buyer's wallet.", values: mints.total },
              ...mints.tiers.map((t) => ({
                label: `· ${t.label}`,
                note: t.label === "Tier not recorded" ? "Early mints, from before the tier was written down." : `Of those, the ones that came out ${t.label}.`,
                values: t.counts,
              })),
              { label: "Bonus One of One", note: "Free One of One NFTs given out by the draw, on top of the mints above.", values: mints.bonus },
            ]}
          />
        )}
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="NFT properties sold" />
        {properties === null ? (
          <NotAvailable />
        ) : (
          <PeriodTable
            lines={[
              { label: "Properties sold", note: "First sales of a property NFT on the market.", values: properties.sold },
              { label: "$CHIMP paid for them", note: "The list price of each property sold, added up.", values: properties.chimp, show: chimp },
            ]}
          />
        )}
        <Note>
          Resales between players are not counted: the site keeps who owns a property now, not a history of resales. The few sales from before properties were NFTs are not counted either. A property taken by
          Astro Corp&apos;s own wallet counts as sold but adds no $CHIMP.
        </Note>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Day by day" aside="last 14 days" />
        <div className="hud-panel overflow-x-auto p-5">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="pb-2 align-bottom font-normal">Day (UTC)</th>
                {["Visitors", "New wallet accounts", "New guest accounts", "Mission games", "Arena matches", "Astrochimps minted", "Properties sold"].map((h) => (
                  <th key={h} className="pb-2 pl-4 text-right align-bottom font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.days.map((day, i) => (
                <tr key={day} className="border-t border-border">
                  <td className="whitespace-nowrap py-1">{weekday(day)}</td>
                  {[
                    visitors?.counting ? visitors.daily[i] : null,
                    players?.dailyWallets[i] ?? null,
                    players?.dailyGuests[i] ?? null,
                    games?.dailyMissions[i] ?? null,
                    games?.arena?.daily[i] ?? null,
                    mints?.daily[i] ?? null,
                    properties?.daily[i] ?? null,
                  ].map((v, col) => (
                    <td key={col} className="mono py-1 pl-4 text-right">
                      {v === null ? dash : n(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          Newest day first. Each column counts the same thing as its section above; a dash means that number is not available.
          <span className="sm:hidden"> On a phone, slide the table sideways to see every column.</span>
        </Note>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Top weekly leaders" aside="top five" />
        {leaders === null ? (
          <NotAvailable />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {leaders.map((week, i) => (
              <WeekPanel key={week.weekStart} label={i === 0 ? "This week" : "Last week"} week={week} />
            ))}
          </div>
        )}
        <Note>
          A week runs Monday to Sunday in UTC, the same week the players&apos; own &ldquo;this week&rdquo; XP runs on. Overall is the XP a player earned in the week across every mission game, streak bonuses
          included. Each game&apos;s list is a player&apos;s best score of the week. The Arena list is the Glory a fighter earned in the week. Guests do not rank, the same as on the public leaderboards.
        </Note>
      </section>

      <IncomeShare income={a.income} rate={rate} />

      <section className="flex flex-col gap-4">
        <SectionHeader title="Beta feedback" />
        {feedback === null ? (
          <NotAvailable />
        ) : (
          <PeriodTable
            first="Last 24 hours"
            lines={[
              { label: "Messages from players", note: "What players wrote from the Feedback button inside Astroworld.", values: feedback.people },
              { label: "Automatic reports", note: "The game's own reports of a visit that went wrong: it closed by itself, the graphics stopped, or a script failed.", values: feedback.auto },
            ]}
          />
        )}
        <div>
          <Link href="/devlog/feedback" className="hud-btn hud-btn-ghost !py-2 !text-[0.7rem]">
            Read the feedback
          </Link>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader title="Growth" />
        {growth === null ? (
          <NotAvailable />
        ) : (
          <>
            <PeriodTable lines={[{ label: "Accounts brought in by a player's link", note: "New accounts made after arriving through someone's referral link.", values: growth.referrals }]} />
            <Note>
              {plural(growth.emailSignups, "email sign-up")} for launch news, not counting anyone who unsubscribed.
              {growth.commissions && ` ${plural(growth.commissions.count, "affiliate commission")} paid inside a purchase so far, ${chimp(growth.commissions.chimp)} $CHIMP in all.`}
            </Note>
          </>
        )}
      </section>
    </div>
  );
}
