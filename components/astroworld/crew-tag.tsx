/**
 * A player's crew tag, in the crew's colour: "[TA] Caesar". Nothing at all
 * for a player with no crew. The tag and colour come from the game server,
 * which only takes them from a pass the site signed (shared/src/crews.ts).
 */
export function CrewTag({ tag, color, className = "" }: { tag?: string; color?: string; className?: string }) {
  if (!tag) return null;
  return (
    <span className={`font-black tracking-wide ${className}`} style={{ color: color || "#fbbf24" }}>
      [{tag}]{" "}
    </span>
  );
}

/**
 * Marks a fighter the server plays itself. Shown wherever their name is
 * (name tag, scoreboard, standings), so nobody takes a bot for a person.
 */
export function BotTag({ bot }: { bot?: boolean }) {
  if (!bot) return null;
  return (
    <span className="ml-1 rounded-sm border border-white/30 bg-white/10 px-1 align-middle text-[0.7em] font-bold uppercase tracking-wider text-white/70" title="Played by the game, not a person">
      Bot
    </span>
  );
}
