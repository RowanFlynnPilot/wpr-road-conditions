// What the article around an embedded page tells it (public/embed.js sends it on scroll):
// where the frame sits in the reader's window, and the article's own address.
let articleUrl: string | null = null;

if (typeof window !== "undefined" && window.parent !== window) {
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.data?.source !== "wpr-road-conditions-host") return;
    if (typeof event.data.href === "string" && /^https?:\/\//.test(event.data.href)) articleUrl = event.data.href;
  });
}

/**
 * A link that opens on one route ("north") or one trip ("trip=wausau:antigo"):
 * the article's address when embedded, else this page's.
 */
export function shareUrl(fragment: string): string {
  const base = articleUrl ?? `${window.location.origin}${window.location.pathname}`;
  return `${base.split("#")[0]}#${fragment}`;
}
