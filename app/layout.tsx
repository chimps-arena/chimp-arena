import type { Metadata, Viewport } from "next";
import { Chakra_Petch, Sora, Space_Mono, Unbounded } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { SessionProvider } from "@/components/session-provider";
import { WalletSessionGuard } from "@/components/wallet-session-guard";
import { TxTrackerProvider } from "@/components/tx-tracker";
import { AppScene } from "@/components/app-scene";
import { NavBar } from "@/components/nav-bar";
import { RefCapture } from "@/components/growth/ref-capture";
import { GoogleAnalytics } from "@/components/analytics/google-analytics";
import { CookieChoicesLink, CookieConsent } from "@/components/analytics/cookie-consent";
import { WelcomeBack } from "@/components/growth/welcome-back";
import { VisitCounter } from "@/components/growth/visit-counter";
import { CopyContractAddress, SocialLinks } from "@/components/social-links";
import { BUY_CHIMP_URL, CHART_URL, SIMILAR_GAMES, SOLSCAN_TOKEN_URL } from "@/lib/links";
import {
  BING_SITE_VERIFICATION,
  GOOGLE_SITE_VERIFICATION,
  SHARE_PICTURE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_ORIGIN,
} from "@/lib/site";

// Body: clean, warm geometric sans.
const bodyFont = Sora({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});
// Stat / wallet / XP readouts: arcade-terminal mono.
const monoFont = Space_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "700"],
});
// Headings, logo, CTAs: expanded, electric display.
const displayFont = Unbounded({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
});

// HUD theme headings and console labels (globals.css "HUD theme") -
// squared-off, engineered.
const hudFont = Chakra_Petch({
  variable: "--font-hud",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: "Astrochimpz | Space game on Solana ($CHIMP)",
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["Astrochimpz", "$CHIMP", "CHIMP token", "Solana game", "space game", "web3 game", "NFT game", "Astrochimp NFT", "GameFi"],
  // No canonical here on purpose. Metadata is inherited: a canonical set in
  // this layout told search engines that every page without one of its own
  // (the game, Safu Bank, My Assets) was a copy of the homepage. Each page names
  // its own address; the homepage does it in app/page.tsx.
  // Proof of ownership for Search Console and Bing Webmaster Tools (lib/site.ts).
  verification: {
    ...(GOOGLE_SITE_VERIFICATION ? { google: GOOGLE_SITE_VERIFICATION } : {}),
    ...(BING_SITE_VERIFICATION ? { other: { "msvalidate.01": BING_SITE_VERIFICATION } } : {}),
  },
  openGraph: {
    type: "website",
    url: SITE_ORIGIN,
    title: "Astrochimpz · Space game on Solana",
    description:
      "Missions, rivalry and crew competition for the $CHIMP community. Fortune lies in the unknown.",
    siteName: "Astrochimpz",
    images: [SHARE_PICTURE],
  },
  twitter: {
    card: "summary_large_image",
    site: "@Astrochimpz",
    title: "Astrochimpz · Space game on Solana",
    description:
      "Missions, rivalry and crew competition for the $CHIMP community. Fortune lies in the unknown.",
    images: [SHARE_PICTURE],
  },
};

// Without this, mobile browsers have no idea this is a responsive site and
// render it at a fake desktop width (~980px), forcing a zoomed-out view on
// load - exactly the "have to zoom out to see everything" symptom. This was
// missing entirely; Next doesn't add a default.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${bodyFont.variable} ${monoFont.variable} ${displayFont.variable} ${hudFont.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AppScene />
        <RefCapture />
        <VisitCounter />
        <GoogleAnalytics />
        <CookieConsent />
        <SessionProvider>
          <TxTrackerProvider>
            <WalletSessionGuard />
            <WelcomeBack />
            <NavBar />
            <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6">
              {children}
            </main>
            <footer
              className="mt-10 w-full border-t"
              style={{ borderColor: "var(--hud-edge)", background: "color-mix(in srgb, var(--background) 70%, transparent)" }}
            >
              <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <a href={BUY_CHIMP_URL} target="_blank" rel="noopener noreferrer" className="hud-btn">
                      Buy $CHIMP ▸
                    </a>
                    <CopyContractAddress full />
                  </div>
                  <SocialLinks />
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
                  <span>© {new Date().getFullYear()} Astrochimpz LLC</span>
                  <a href={CHART_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Chart</a>
                  <a href={SOLSCAN_TOKEN_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Solscan</a>
                  <Link href="/blog" className="hover:text-foreground">Blog</Link>
                  <a href="/whitepaper" className="hover:text-foreground">Whitepaper</a>
                  <a href="/legal" className="hover:text-foreground">Legal</a>
                  <a href="/legal/mint-license" className="hover:text-foreground">NFT Mint Terms</a>
                  <CookieChoicesLink />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-4 text-xs text-muted" style={{ borderColor: "var(--hud-edge)" }}>
                  <span className="hud-label">Other web3 games</span>
                  {SIMILAR_GAMES.map((g) => (
                    <a key={g.name} href={g.href} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">
                      {g.name}
                    </a>
                  ))}
                  <span className="opacity-60">Not affiliated.</span>
                </div>
              </div>
            </footer>
          </TxTrackerProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
