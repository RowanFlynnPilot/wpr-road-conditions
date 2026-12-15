export interface Sponsor {
  name: string;
  url: string;
  /** Leave empty to set the name in the display face instead. */
  logoUrl: string;
  /** "What they offer — where they are": the part after the dash is set smaller. */
  tagline: string;
}

// Set to a Sponsor object to show the "Presented by" lockup. While it is null the
// slot shows a "Sponsorship available" card instead, so the placement sells itself.
export const SPONSOR: Sponsor | null = null;

export const SALES_EMAIL = "weber.chris@wausaupilotandreview.com";

// --- Demo mode --------------------------------------------------------------
// Not dead code. Adding ?demo to the page URL fills an OPEN slot with this
// placeholder so sales can show a prospect their name over live data. A sold
// slot is never overridden, and readers without the parameter never see it.
const DEMO: Sponsor = {
  name: "Your Brand Here",
  url: "",
  logoUrl: "",
  tagline: "Your message to central Wisconsin drivers — your address or offer here",
};

export const IS_DEMO = !SPONSOR && new URLSearchParams(window.location.search).has("demo");
export const ACTIVE_SPONSOR: Sponsor | null = SPONSOR ?? (IS_DEMO ? DEMO : null);
