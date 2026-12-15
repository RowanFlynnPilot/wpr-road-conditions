import { SPONSOR } from "../sponsor";

export function SponsorBanner() {
  if (!SPONSOR) return null;
  return (
    <a className="sponsor" href={SPONSOR.url} target="_blank" rel="sponsored noopener">
      <span className="sponsor__label">Presented by</span>
      <img src={SPONSOR.logoUrl} alt={SPONSOR.name} />
      <span className="sponsor__tagline">{SPONSOR.tagline}</span>
    </a>
  );
}
