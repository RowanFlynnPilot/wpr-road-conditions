// Privacy-light analytics, the same arrangement as WPR's sports trackers: load
// Plausible (cookieless, no consent banner) only if a domain is configured, and
// expose `track` for sponsor clicks and engagement. With `domain` set to "" every
// function here is a no-op and no script loads.
//
// Page views are a sponsor's impressions; "Sponsor Click" is their click-through.
// Data only flows once the domain is a site in WPR's Plausible account; until
// then events are sent and dropped.
export const ANALYTICS = {
  domain: "rowanflynnpilot.github.io",
  src: "https://plausible.io/js/script.js",
};

type Plausible = ((event: string, options?: { props: Record<string, string> }) => void) & { q?: unknown[] };
declare global {
  interface Window {
    plausible?: Plausible;
  }
}

let started = false;

export function initAnalytics(): void {
  if (started || !ANALYTICS.domain) return;
  started = true;
  // Queue stub, so an event fired before the script loads is not lost.
  window.plausible =
    window.plausible ||
    function (...args: unknown[]) {
      (window.plausible!.q = window.plausible!.q || []).push(args);
    };
  const script = document.createElement("script");
  script.defer = true;
  script.src = ANALYTICS.src;
  script.setAttribute("data-domain", ANALYTICS.domain);
  document.head.appendChild(script);
}

export function track(event: string, props?: Record<string, string>): void {
  window.plausible?.(event, props ? { props } : undefined);
}
