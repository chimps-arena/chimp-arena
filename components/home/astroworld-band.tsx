import Image from "next/image";
import Link from "next/link";
import { Swords } from "lucide-react";
import { Lamp } from "@/components/hud";

/**
 * The game, shown: a screenshot taken in Astroworld, with the way in.
 * The picture is public/home/astroworld-core.webp: the Core at high quality with
 * the HUD hidden, the camera pinned by the dev hook window.__awCam
 * (scripts/astroworld-snapshot.mjs). Retake it when the Core changes enough
 * that it no longer looks like this.
 */
export function AstroworldBand() {
  return (
    <section className="world-band">
      <Image
        src="/home/astroworld-core.webp"
        alt="The Chimp Arena Cantina in Astroworld's Core, under a ringed planet. A screenshot from the game."
        fill
        sizes="(min-width: 1152px) 1104px, 100vw"
        className="world-band-shot"
      />
      <div className="flex w-full flex-col justify-start gap-3 p-6 sm:max-w-[34rem] sm:justify-center sm:p-10">
        <span className="hud-label flex items-center gap-2 !text-[color:var(--gold)]">
          <Lamp color="var(--good)" live /> Beta · free to play
        </span>
        <h2 className="arena-title metal-text !text-4xl sm:!text-5xl">Astroworld</h2>
        <p className="max-w-prose text-sm text-foreground/85 sm:text-base">
          A live 3D world. Fight in the Arena, then walk the Core as your Astrochimp.
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href="/astroworld" className="hud-btn">
            <Swords className="h-4 w-4" aria-hidden="true" /> Fight now
          </Link>
          <span className="hud-label">No wallet needed</span>
        </div>
      </div>
    </section>
  );
}
