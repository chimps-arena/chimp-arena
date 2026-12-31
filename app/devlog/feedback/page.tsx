import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PageHeader, SectionHeader, tint } from "@/components/hud";
import { DEVLOG_COOKIE, tokenValid } from "@/lib/devlog";
import { betaFeedback, browserLabel, deviceKind, type FeedbackContext, type FeedbackRow } from "@/lib/astroworld/feedback-store";

/**
 * Beta feedback, for the team: what players wrote from the Feedback button in
 * Astroworld, and the game's own reports of visits that went wrong (it closed
 * by itself, the graphics stopped, a script failed). Behind the dev log's PIN:
 * it lives under /devlog so the same unlock opens it.
 */
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Beta feedback",
  robots: { index: false, follow: false },
};

const ROWS = 400;
const DAY_MS = 86_400_000;

type Show = "all" | "people" | "auto";
const SHOWS: { key: Show; label: string }[] = [
  { key: "all", label: "Everything" },
  { key: "people", label: "From players" },
  { key: "auto", label: "Automatic reports" },
];

const KIND: Record<string, { label: string; color: string }> = {
  closed: { label: "Closed by itself", color: "var(--bad)" },
  "graphics-lost": { label: "Graphics stopped", color: "var(--bad)" },
  error: { label: "Script error", color: "var(--hud-amber)" },
};

/** Where in a visit an automatic report came from, in the order a visit goes. */
const STAGES: [string, string][] = [
  ["open", "Page opening"],
  ["door", "Start screen"],
  ["fight", "Loading a match"],
  ["explore", "Loading the open world"],
  ["joined", "First seconds of play"],
  ["playing", "While playing"],
];
const WHERE: Record<string, string> = { door: "Start screen", arena: "In a match", world: "Open world" };

const when = (iso: string) =>
  `${new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;

const str = (c: FeedbackContext, key: string) => (typeof c[key] === "string" ? (c[key] as string) : null);
const num = (c: FeedbackContext, key: string) => (typeof c[key] === "number" ? (c[key] as number) : null);

/** The device and visit facts kept with a row, as one quiet line. */
function facts(c: FeedbackContext): string[] {
  const out: string[] = [];
  const browser = str(c, "browser");
  if (browser) out.push(browserLabel(browser));
  const screen = str(c, "screen");
  if (screen) out.push(`screen ${screen.replace("x", " x ")}`);
  if (c.quality === "low" || c.quality === "high") out.push(`${c.quality === "low" ? "Low" : "High"} graphics`);
  if (c.safe === true) out.push("safe mode");
  const memory = num(c, "memoryGB");
  if (memory !== null) out.push(`${memory} GB memory`);
  const cores = num(c, "cores");
  if (cores !== null) out.push(`${cores} processor cores`);
  const net = str(c, "net");
  if (net) out.push(`${net} connection`);
  const gpu = str(c, "gpu");
  if (gpu) out.push(gpu);
  const inStage = num(c, "inStage");
  if (inStage !== null) out.push(`${inStage} s into that stage`);
  if (c.hidden === true) out.push("the page was in the background");
  const shapes = num(c, "geometries");
  const pictures = num(c, "textures");
  if (shapes !== null && pictures !== null) {
    const shaders = num(c, "shaders");
    const calls = num(c, "drawCalls");
    const script = num(c, "scriptMB");
    out.push(
      `holding ${shapes} shapes, ${pictures} pictures${shaders !== null ? `, ${shaders} shaders` : ""}${calls !== null ? `, ${calls} draw calls a frame` : ""}${script !== null ? `, ${script} MB of script memory` : ""}`,
    );
  }
  if (c.online === false) out.push("not connected to the game server");
  return out;
}

function Row({ row }: { row: FeedbackRow }) {
  const c = row.context;
  const kind = row.auto ? KIND[str(c, "kind") ?? ""] : null;
  const device = deviceKind(c);
  const where = row.auto ? null : WHERE[str(c, "where") ?? ""];
  const line = facts(c);
  return (
    <article className="hud-panel flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="hud-tag" style={tint(row.auto ? "var(--hud-amber)" : "var(--hud-cyan)")}>
          {row.auto ? "Automatic" : "Player"}
        </span>
        {kind && (
          <span className="hud-tag" style={tint(kind.color)}>
            {kind.label}
          </span>
        )}
        {device && <span className="hud-tag">{device}</span>}
        {where && <span className="hud-tag">{where}</span>}
        <span className="mono ml-auto text-xs text-muted">{when(row.at)}</span>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{row.message}</p>
      {!row.auto && (
        <p className="text-xs text-muted">
          {row.handle ? `From ${row.handle}` : "Not signed in"}
          {row.contact ? ` · reach them at ${row.contact}` : ""}
        </p>
      )}
      {line.length > 0 && <p className="break-words text-xs text-muted">{line.join(" · ")}</p>}
    </article>
  );
}

/** One number with its label. */
function Count({ n, label, bad = false }: { n: number; label: string; bad?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className={`mono text-2xl font-bold ${bad && n > 0 ? "text-bad" : ""}`}>{n}</span>
      <span className="text-xs text-muted">{label}</span>
    </div>
  );
}

function Summary({ rows }: { rows: FeedbackRow[] }) {
  // Counted from the request's own clock: this page is rendered fresh on every visit.
  const now = new Date().getTime();
  const within = (ms: number) => rows.filter((r) => now - Date.parse(r.at) <= ms);
  const tally = (list: FeedbackRow[]) => ({
    people: list.filter((r) => !r.auto).length,
    closed: list.filter((r) => r.auto && r.context.kind === "closed").length,
    graphics: list.filter((r) => r.auto && r.context.kind === "graphics-lost").length,
    errors: list.filter((r) => r.auto && r.context.kind === "error").length,
  });
  const week = within(7 * DAY_MS);
  const day = tally(within(DAY_MS));
  const seven = tally(week);
  const trouble = week.filter((r) => r.auto);
  const byStage = STAGES.map(([key, label]) => {
    const here = trouble.filter((r) => r.context.stage === key);
    const phones = here.filter((r) => deviceKind(r.context) !== "Computer").length;
    return { label, total: here.length, phones, computers: here.length - phones };
  }).filter((s) => s.total > 0);
  const byBrowser = new Map<string, number>();
  for (const r of trouble) {
    const b = str(r.context, "browser");
    const name = b ? browserLabel(b) : "Unknown browser";
    byBrowser.set(name, (byBrowser.get(name) ?? 0) + 1);
  }
  const browsers = [...byBrowser].sort((a, b) => b[1] - a[1]).slice(0, 6);
  return (
    <section className="flex flex-col gap-4">
      <SectionHeader title="At a glance" />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="hud-panel flex flex-col gap-4 p-5">
          <div>
            <div className="hud-label">Last 24 hours</div>
            <div className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Count n={day.people} label="messages from players" />
              <Count n={day.closed} label="closed by itself" bad />
              <Count n={day.graphics} label="graphics stopped" bad />
              <Count n={day.errors} label="script errors" bad />
            </div>
          </div>
          <div>
            <div className="hud-label">Last 7 days</div>
            <div className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Count n={seven.people} label="messages from players" />
              <Count n={seven.closed} label="closed by itself" bad />
              <Count n={seven.graphics} label="graphics stopped" bad />
              <Count n={seven.errors} label="script errors" bad />
            </div>
          </div>
        </div>
        <div className="hud-panel flex flex-col gap-4 p-5">
          <div>
            <div className="hud-label">Where visits went wrong, last 7 days</div>
            {byStage.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No automatic reports in the last 7 days.</p>
            ) : (
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="pb-1 align-bottom font-normal">Stage</th>
                    <th className="pb-1 pl-3 text-right align-bottom font-normal">Reports</th>
                    <th className="pb-1 pl-3 text-right align-bottom font-normal">Phones and tablets</th>
                    <th className="pb-1 pl-3 text-right align-bottom font-normal">Computers</th>
                  </tr>
                </thead>
                <tbody>
                  {byStage.map((s) => (
                    <tr key={s.label} className="border-t border-border">
                      <td className="py-1">{s.label}</td>
                      <td className="mono py-1 text-right">{s.total}</td>
                      <td className="mono py-1 text-right">{s.phones}</td>
                      <td className="mono py-1 text-right">{s.computers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {browsers.length > 0 && (
            <div>
              <div className="hud-label">On which browsers</div>
              <p className="mt-2 text-sm text-muted">{browsers.map(([name, n]) => `${name} ${n}`).join(" · ")}</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default async function BetaFeedbackPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  // The same lock as the dev log. Its cookie is scoped to /devlog, which this page is under.
  if (!tokenValid((await cookies()).get(DEVLOG_COOKIE)?.value)) redirect("/devlog");

  const params = await searchParams;
  const show: Show = SHOWS.some((s) => s.key === params.show) ? (params.show as Show) : "all";
  const rows = await betaFeedback(ROWS);
  const shown = rows?.filter((r) => (show === "all" ? true : show === "auto" ? r.auto : !r.auto)) ?? [];

  return (
    <div className="hud mx-auto flex max-w-6xl flex-col gap-8">
      <PageHeader
        kicker="Team only · Astroworld beta"
        title="Beta feedback"
        blurb="What players wrote from the Feedback button in the game, and the game's own reports of visits that went wrong. Newest first."
      >
        <Link href="/devlog" className="hud-btn hud-btn-ghost !py-2 !text-[0.7rem]">
          Back to the dev log
        </Link>
      </PageHeader>

      {rows === null ? (
        <div className="hud-panel p-5 text-sm text-bad">Feedback couldn&apos;t load. Try again shortly.</div>
      ) : (
        <>
          <Summary rows={rows} />

          <section className="flex flex-col gap-4">
            <SectionHeader title="Reports" aside={`${shown.length} shown`} />
            <div className="flex flex-wrap gap-2">
              {SHOWS.map((s) => (
                <Link
                  key={s.key}
                  href={s.key === "all" ? "/devlog/feedback" : `/devlog/feedback?show=${s.key}`}
                  aria-current={show === s.key ? "page" : undefined}
                  className={`hud-btn !py-2 !text-[0.7rem] ${show === s.key ? "" : "hud-btn-ghost"}`}
                >
                  {s.label}
                </Link>
              ))}
            </div>
            {shown.length === 0 && (
              <div className="hud-panel p-5 text-sm text-muted">
                {show === "auto" ? "No automatic reports yet: no visit has gone wrong." : show === "people" ? "No player has written yet." : "Nothing here yet."}
              </div>
            )}
            <div className="flex flex-col gap-3">
              {shown.map((r) => (
                <Row key={r.id} row={r} />
              ))}
            </div>
            {rows.length === ROWS && <p className="text-xs text-muted">Showing the newest {ROWS}. Older ones are in the beta_feedback table in Supabase.</p>}
          </section>
        </>
      )}
    </div>
  );
}
