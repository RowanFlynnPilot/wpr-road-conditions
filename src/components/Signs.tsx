import { ago } from "../conditions";
import type { Sign } from "../types";

/** What the overhead highway message boards say right now, set like the boards themselves. */
export function Signs({ signs, now }: { signs: Sign[]; now: number }) {
  if (signs.length === 0) return null;
  return (
    <section aria-labelledby="signs-title" className="section">
      <div className="section__head">
        <h2 id="signs-title">On the highway message boards</h2>
        <p className="section__note">As posted by WisDOT</p>
      </div>
      <ul className="signs">
        {signs.map((sign) => (
          <li key={sign.id} className="sign">
            <div className="sign__board">
              {sign.pages.map((page, index) => (
                <p key={index} className="sign__page">
                  {page.map((line, i) => (
                    <span key={i}>{line}</span>
                  ))}
                </p>
              ))}
            </div>
            <p className="sign__where">{sign.name}</p>
            <p className="sign__time mono">Posted {ago(sign.updated, now)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
