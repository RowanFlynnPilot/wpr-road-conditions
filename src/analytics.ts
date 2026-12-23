// Visit counting, into Wausau Pilot & Review's own Google Analytics 4 property
// (the ID wausaupilotandreview.com itself uses), the same arrangement as the
// Care Ledger and Property Transactions tools. Page views are a sponsor's
// impressions; `sponsor_click` is their click-through. Hits from this page carry
// the rowanflynnpilot.github.io hostname, so they can be told apart from the
// WordPress page that frames it (which the site counts itself).
//
// Set up to learn which features get used and nothing about who used them:
//  - no cookies and no stored visitor ID (analytics storage is denied, so
//    Google gets cookieless pings and no consent banner is needed, inside the
//    WordPress frame or out of it);
//  - no advertising features, signals or personalization;
//  - nothing at all for a browser that sends Do Not Track or Global Privacy
//    Control, or on a local or test address.
// Set ID to "" to turn it off entirely.
const ID = "G-CXWNY53DN1";

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

const off =
  !ID ||
  /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test)$/.test(location.hostname) ||
  location.protocol === "file:" ||
  navigator.doNotTrack === "1" ||
  (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

// gtag reads the `arguments` object itself, not an array, so this cannot be an arrow function.
function gtag(..._args: unknown[]): void {
  // eslint-disable-next-line prefer-rest-params
  (window.dataLayer = window.dataLayer || []).push(arguments);
}

let started = false;

export function initAnalytics(): void {
  if (started || off) return;
  started = true;
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "denied",
  });
  gtag("js", new Date());
  gtag("config", ID, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    // WPR's property scans pages for "user-provided data" and found the
    // newsroom's own address in another tool's footer. Not here.
    allow_enhanced_conversions: false,
    page_location: location.origin + location.pathname,
    // Framed in an article (the WordPress embed) or opened on its own.
    embedded: window.self !== window.top ? "yes" : "no",
  });
  // The tag's own script (about 200 kB) waits until the page has drawn and the browser is idle;
  // events queue in `dataLayer` meanwhile and are sent, with the page view, once it loads.
  const load = () => {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
    document.head.appendChild(script);
  };
  const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(load, { timeout: 4000 }) : setTimeout(load, 2000));
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}

/**
 * Events: sponsor_click, sponsor_inquiry, route_select (from: card, hub, map, storm),
 * camera_open, route_share, show_on_map, show_detail, map_layer, radar_play,
 * map_fullscreen, forecast_town, trip_plan.
 */
export function track(event: string, params: Record<string, string> = {}): void {
  if (!off) gtag("event", event, params);
}
