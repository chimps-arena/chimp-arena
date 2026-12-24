import Link from "next/link";
import { MissionGlyph } from "@/components/glyphs";
import { Lamp, tint } from "@/components/hud";
import type { MeResponse } from "@/lib/types";

type MissionStatus = MeResponse["today"]["missions"][number];

const TYPE_COLOR: Record<string, string> = {
  reaction: "var(--hud-amber)",
  trivia: "var(--hud-cyan)",
  "astro-run": "var(--accent-3)",
  dodge: "var(--accent-4)",
  mining: "var(--accent-violet)",
};

export function MissionCard({ status }: { status: MissionStatus; index?: number }) {
  const { def, completed, xpEarned } = status;
  const color = TYPE_COLOR[def.type] ?? "var(--hud-cyan)";

  if (def.comingSoon) {
    return (
      <div className="hud-panel flex flex-col gap-4 p-5 opacity-70" style={tint("var(--muted)")}>
        <div className="flex items-center justify-between">
          <span className="hud-label flex items-center gap-1.5">
            <Lamp color="var(--muted)" /> Coming soon
          </span>
        </div>
        <div className="flex flex-col gap-3">
          <span className="hud-well">
            <MissionGlyph type={def.type} className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-lg font-bold uppercase leading-tight">{def.title}</h3>
            <p className="mt-1 line-clamp-2 text-sm text-muted" title={def.blurb}>{def.blurb}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Link href={def.href} className="hud-panel lift group flex flex-col gap-4 p-5" style={tint(color)}>
      <div className="flex items-center justify-between">
        <span className="hud-label flex items-center gap-1.5">
          <Lamp color={completed ? "var(--good)" : "var(--hud-amber)"} live={!completed} />
          {completed ? "Cleared" : "Ready"}
        </span>
      </div>

      <div className="flex flex-col gap-3">
        <span className="hud-well">
          <MissionGlyph type={def.type} className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="text-lg font-bold uppercase leading-tight">{def.title}</h3>
          <p className="mt-1 line-clamp-2 text-sm text-muted" title={def.blurb}>{def.blurb}</p>
        </div>
      </div>

      <div
        className="mt-auto flex items-end justify-between border-t pt-3"
        style={{ borderColor: "var(--hud-edge)" }}
      >
        <div>
          <div className="hud-label">{completed ? "Earned today" : "Reward"}</div>
          <div className="hud-value text-sm" style={{ color: completed ? "var(--good)" : color }}>
            {completed ? `+${xpEarned}` : `${def.baseXp}+`} XP
          </div>
        </div>
        <span
          className="hud-label !text-[0.72rem] transition group-hover:translate-x-0.5"
          style={{ color }}
        >
          {completed ? "Replay ▸" : "Launch ▸"}
        </span>
      </div>
    </Link>
  );
}
