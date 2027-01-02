"use client";

import { useEffect, useSyncExternalStore } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { GA_MEASUREMENT_ID } from "@/lib/site";
import { CONSENT_KEY, CONSENT_REGIONS, TEAM_PATH } from "@/lib/analytics/consent";

/**
 * Google Analytics 4 for the public site.
 *
 * - Off unless a measurement ID is set (lib/site.ts), and only on the live
 *   address: local runs and Vercel previews load nothing, so test visits
 *   never reach the reports. NEXT_PUBLIC_GA_ANY_HOST=1 lifts that for a
 *   local check.
 * - Consent comes first: the settings below are queued before the tag
 *   starts, so the very first hit already obeys them (lib/analytics/consent.ts).
 * - Page views are Google's own: one when the tag starts, and one each time
 *   the address changes ("Page changes based on browser history events", on
 *   by default in a GA4 web stream). Do not also send page_view by hand, or
 *   every page counts twice.
 * - The team's pages (/devlog, /admin) are not counted.
 */
const LIVE_HOSTS = ["astrochimpz.com", "www.astrochimpz.com"];
const ANY_HOST = process.env.NEXT_PUBLIC_GA_ANY_HOST === "1";

const never = () => () => {};
const hostNow = () => window.location.hostname;
const hostOnServer = () => "";

function bootScript(id: string) {
  const off = "ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'";
  return `(function(){
var id=${JSON.stringify(id)};
window.dataLayer=window.dataLayer||[];
function gtag(){dataLayer.push(arguments);}
window.gtag=gtag;
gtag('consent','default',{${off},analytics_storage:'granted'});
gtag('consent','default',{${off},analytics_storage:'denied',region:${JSON.stringify(CONSENT_REGIONS)}});
var choice=null;
try{choice=localStorage.getItem(${JSON.stringify(CONSENT_KEY)});}catch(e){}
if(navigator.globalPrivacyControl===true)choice='denied';
if(choice==='granted'||choice==='denied')gtag('consent','update',{analytics_storage:choice});
if(${TEAM_PATH}.test(location.pathname))window['ga-disable-'+id]=true;
gtag('js',new Date());
gtag('config',id,{allow_google_signals:false,allow_ad_personalization_signals:false});
})();`;
}

export function GoogleAnalytics() {
  const id = GA_MEASUREMENT_ID;
  const host = useSyncExternalStore(never, hostNow, hostOnServer);
  const pathname = usePathname();
  const live = Boolean(id) && (ANY_HOST ? host !== "" : LIVE_HOSTS.includes(host));

  // Google reads this switch each time it is about to send: flip it as the
  // visitor moves between public pages and the team's.
  useEffect(() => {
    if (!live) return;
    (window as unknown as Record<string, boolean>)[`ga-disable-${id}`] = TEAM_PATH.test(pathname);
  }, [live, id, pathname]);

  if (!live) return null;
  return (
    <>
      <Script id="ga-boot" strategy="afterInteractive">
        {bootScript(id)}
      </Script>
      <Script
        id="ga-tag"
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`}
      />
    </>
  );
}

/** True where the tag above runs: the cookie question follows the same rule. */
export function useAnalyticsLive(): boolean {
  const host = useSyncExternalStore(never, hostNow, hostOnServer);
  return Boolean(GA_MEASUREMENT_ID) && (ANY_HOST ? host !== "" : LIVE_HOSTS.includes(host));
}
