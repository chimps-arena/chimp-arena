/**
 * The visitor's answer to "may Google Analytics set its cookies?", kept in
 * this browser only. The Google tag itself is started in
 * components/analytics/google-analytics.tsx, which reads the same key before
 * it sends anything.
 *
 * Where nobody has answered: Google treats visitors in the countries of
 * CONSENT_REGIONS as "no" (no cookies, no identifiers) and everyone else as
 * "yes" for plain visit counting. Advertising signals are off everywhere.
 */
export const CONSENT_KEY = "ac.analytics-consent";

export type ConsentChoice = "granted" | "denied";

/**
 * Countries whose law asks for a yes before an analytics cookie is set: the
 * European Economic Area, the United Kingdom and Switzerland. Google works
 * out the visitor's country itself; the site never looks up an address.
 */
export const CONSENT_REGIONS = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "GB", "CH",
];

/** Pages only the team opens. Their visits are not counted. */
export const TEAM_PATH = /^\/(devlog|admin)(\/|$)/;

type Gtag = (...args: unknown[]) => void;

const listeners = new Set<() => void>();
let askedFor = false;

function emit() {
  for (const l of listeners) l();
}

export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function readChoice(): ConsentChoice | null {
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

/** A browser set to "do not sell or share" (Global Privacy Control) has already answered no. */
export function browserSaysNo(): boolean {
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

/**
 * A guess from the device's clock, used only to decide whether to show the
 * question unasked. Wrong guesses are harmless either way: Google's own
 * country check decides what is stored, and the footer link opens the
 * question for anyone.
 */
export function clockSaysEurope(): boolean {
  let zone = "";
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return false;
  }
  return (
    zone.startsWith("Europe/") ||
    ["Atlantic/Reykjavik", "Atlantic/Canary", "Atlantic/Madeira", "Atlantic/Azores", "Atlantic/Faroe",
     "Africa/Ceuta", "Arctic/Longyearbyen", "Asia/Nicosia", "Asia/Famagusta"].includes(zone)
  );
}

/**
 * "ask" = show the question unasked, "asked" = the visitor pressed the
 * footer link, "quiet" = show nothing. One string so React can compare it.
 */
export function consentSnapshot(): "ask" | "asked" | "quiet" {
  if (askedFor) return "asked";
  if (readChoice() || browserSaysNo()) return "quiet";
  return clockSaysEurope() ? "ask" : "quiet";
}

/** The footer's "Cookie choices" link: show the question now, whoever is asking. */
export function openConsent() {
  askedFor = true;
  emit();
}

function dropGoogleCookies() {
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter((n) => n === "_ga" || n.startsWith("_ga_"));
  const host = window.location.hostname;
  const bare = host.replace(/^www\./, "");
  for (const n of names) {
    for (const domain of ["", `; domain=${host}`, `; domain=.${bare}`]) {
      document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }
  }
}

export function answerConsent(choice: ConsentChoice) {
  try {
    window.localStorage.setItem(CONSENT_KEY, choice);
  } catch {
    // Private windows may refuse storage: the answer then lasts for this page only.
  }
  const gtag = (window as Window & { gtag?: Gtag }).gtag;
  gtag?.("consent", "update", { analytics_storage: choice });
  if (choice === "denied") dropGoogleCookies();
  askedFor = false;
  emit();
}
