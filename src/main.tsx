import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// When embedded, tell the host page how tall the content is so the iframe can
// size itself (same message shape as WPR's other embeds; see README). The
// height is not sensitive, hence targetOrigin "*".
if (window.parent !== window) {
  new ResizeObserver(() => {
    window.parent.postMessage(
      { source: "wpr-road-conditions", height: document.documentElement.offsetHeight },
      "*",
    );
  }).observe(document.documentElement);
}
