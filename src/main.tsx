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
// size itself; public/embed.js on the host side applies it. The height is not
// sensitive, hence targetOrigin "*".
if (window.parent !== window) {
  const report = () => {
    const height = document.documentElement.offsetHeight;
    if (height > 0) window.parent.postMessage({ source: "wpr-road-conditions", height }, "*");
  };
  new ResizeObserver(report).observe(document.documentElement);
  // embed.js asks again once it has loaded, in case it missed the first report.
  window.addEventListener("message", (event) => {
    if (event.source === window.parent && event.data === "wpr-road-conditions?") report();
  });
}
