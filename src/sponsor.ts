export interface Sponsor {
  name: string;
  url: string;
  logoUrl: string;
  tagline: string;
}

// Set to a Sponsor object to show the "Presented by" banner. null hides it.
export const SPONSOR: Sponsor | null = null;
