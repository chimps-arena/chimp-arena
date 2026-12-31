"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GA_MEASUREMENT_ID } from "@/lib/site";
import { TEAM_PATH, answerConsent, consentSnapshot, openConsent, subscribeConsent } from "@/lib/analytics/consent";
import { useAnalyticsLive } from "./google-analytics";

const quietOnServer = () => "quiet" as const;

/**
 * The one question the site asks about cookies: may Google Analytics set
 * its own. Shown unasked only where the law wants an answer first (a guess
 * from the device's clock; Google's country check is what really decides),
 * and to anyone who presses "Cookie choices" in the footer.
 *
 * It never covers the game: Astroworld fills the window and its controls sit
 * where this would. A visitor who lands there is asked on their next page
 * (the footer link still opens it there, since that is the visitor asking).
 */
export function CookieConsent() {
  const live = useAnalyticsLive();
  const pathname = usePathname();
  const state = useSyncExternalStore(subscribeConsent, consentSnapshot, quietOnServer);

  if (!live || state === "quiet") return null;
  const inGame = pathname === "/astroworld" || pathname.startsWith("/astroworld/");
  if (state === "ask" && (inGame || TEAM_PATH.test(pathname))) return null;

  return (
    <div
      role="dialog"
      aria-label="Cookie choices"
      className="fixed inset-x-3 bottom-3 z-40 sm:left-auto sm:right-4 sm:w-[22rem]"
    >
      {/* solid, unlike other cards: it sits on top of whatever the page is showing and must stay readable */}
      <div className="card flex flex-col gap-3 p-4 shadow-2xl" style={{ background: "var(--surface)" }}>
        <p className="text-sm leading-relaxed">
          May we count your visit with Google Analytics? It sets a cookie so we can see which pages get read. No
          ads, and the game works the same either way.{" "}
          <Link href="/legal#privacy" className="text-accent underline">
            Privacy
          </Link>
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="hud-btn !px-4 !py-2 !text-[0.7rem]" onClick={() => answerConsent("granted")}>
            OK
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-ghost !px-4 !py-2 !text-[0.7rem]"
            onClick={() => answerConsent("denied")}
          >
            No thanks
          </button>
        </div>
      </div>
    </div>
  );
}

/** Footer link that brings the question back, so a yes can be withdrawn as easily as it was given. */
export function CookieChoicesLink() {
  if (!GA_MEASUREMENT_ID) return null;
  return (
    <button type="button" onClick={openConsent} className="hover:text-foreground">
      Cookie choices
    </button>
  );
}
