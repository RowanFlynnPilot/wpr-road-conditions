import { useState } from "react";
import { track } from "../analytics";
import { ACTIVE_SPONSOR, IS_DEMO, SALES_EMAIL } from "../sponsor";
import { ArrowIcon } from "./icons";

const INQUIRY = `mailto:${SALES_EMAIL}?subject=${encodeURIComponent("Road conditions sponsorship")}`;

const tagged = (url: string) => {
  if (!url.startsWith("http")) return url;
  const target = new URL(url);
  target.searchParams.set("utm_source", "wausaupilotandreview");
  target.searchParams.set("utm_medium", "widget");
  target.searchParams.set("utm_campaign", "road-conditions");
  return target.toString();
};

/** The slot while it is unsold: says the placement exists and how to ask for it. */
function OpenSlot() {
  const [copied, setCopied] = useState(false);
  // A desk with no mail app does nothing on a mailto click, so the address is
  // also copied and the button says so.
  const onClick = () => {
    track("sponsor_inquiry", { slot: "header" });
    navigator.clipboard
      ?.writeText(SALES_EMAIL)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 4000);
      })
      .catch(() => {});
  };
  return (
    <aside className="sponsor sponsor--open" aria-label="Sponsorship available">
      <span className="sponsor__label">Sponsorship available</span>
      <span className="sponsor__pitch">
        <strong>Put your business on the page central Wisconsin checks before it drives.</strong>
        <span>One sponsor, shown on every visit. {SALES_EMAIL}</span>
      </span>
      <a className="sponsor__cta" href={INQUIRY} onClick={onClick}>
        {copied ? "✓ Address copied" : "Sponsor this page"}
        {!copied && <ArrowIcon size={14} />}
      </a>
    </aside>
  );
}

export function SponsorBanner() {
  const sponsor = ACTIVE_SPONSOR;
  if (!sponsor) return <OpenSlot />;
  const [offer, where] = sponsor.tagline.split(/\s+—\s+/);
  return (
    <>
      {IS_DEMO && (
        <p className="demo-ribbon">
          Sponsor preview. This placement is open: <a href={INQUIRY}>{SALES_EMAIL}</a>
        </p>
      )}
      <a
        className="sponsor"
        href={IS_DEMO ? INQUIRY : tagged(sponsor.url)}
        target="_blank"
        rel="noopener noreferrer sponsored"
        onClick={() => track("sponsor_click", { slot: "header", sponsor: sponsor.name })}
      >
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
