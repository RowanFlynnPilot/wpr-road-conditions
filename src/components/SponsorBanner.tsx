import { ACTIVE_SPONSOR, IS_DEMO, SALES_EMAIL } from "../sponsor";

const tagged = (url: string) => {
  if (!url.startsWith("http")) return url;
  const target = new URL(url);
  target.searchParams.set("utm_source", "wausaupilotandreview");
  target.searchParams.set("utm_medium", "widget");
  target.searchParams.set("utm_campaign", "road-conditions");
  return target.toString();
};

export function SponsorBanner() {
  const sponsor = ACTIVE_SPONSOR;
  if (!sponsor) return null;
  const [offer, where] = sponsor.tagline.split(/\s+—\s+/);
  return (
    <>
      {IS_DEMO && (
        <p className="demo-ribbon">
          Sponsor preview. This placement is open: <a href={`mailto:${SALES_EMAIL}`}>{SALES_EMAIL}</a>
        </p>
      )}
      <a className="sponsor" href={tagged(sponsor.url)} target="_blank" rel="noopener noreferrer sponsored">
        <span className="sponsor__label">Presented by</span>
        {sponsor.logoUrl ? (
          <img src={sponsor.logoUrl} alt={sponsor.name} />
        ) : (
          <span className="sponsor__name">{sponsor.name}</span>
        )}
        <span className="sponsor__tagline">
          <strong>{offer}</strong>
          {where && <span>{where}</span>}
        </span>
      </a>
    </>
  );
}
