// Photographs the small card (?mini&image) from the built site into dist/newsletter.png, the
// picture the morning newsletter points at. An email cannot run the tool, so each deploy run
// leaves a fresh still at one fixed address. Run after `npm run build`:
//
//   node scripts/newsletter-image.mjs             dist/newsletter.png, from dist's own data
//   node scripts/newsletter-image.mjs --generic   public/newsletter.png, the card with no report
//
// The second is the committed stand-in: the build copies it to dist, and this script replaces
// it only when the photograph succeeds, so the newsletter never points at a missing picture.
// Needs Chrome, Chromium or Edge (GitHub's runners have Chrome); no packages.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const GENERIC = process.argv.includes("--generic");
const OUT = GENERIC ? join(ROOT, "public", "newsletter.png") : join(DIST, "newsletter.png");
const WIDTH = 600; // an email column; drawn at twice that for sharp screens
const HEIGHT = 340;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

function browser() {
  const named = [process.env.CHROME_PATH, "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
  const installed = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  for (const path of installed) if (existsSync(path)) return path;
  for (const name of named) if (name && spawnSync(name, ["--version"], { stdio: "ignore" }).status === 0) return name;
  throw new Error("no Chrome, Chromium or Edge found (set CHROME_PATH)");
}

if (!existsSync(join(DIST, "index.html"))) throw new Error("dist/ is missing: run `npm run build` first");

const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname)).replace(/^[/\\]+/, "") || "index.html";
  const file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));

try {
  const before = existsSync(OUT) ? statSync(OUT).mtimeMs : 0;
  const url = `http://127.0.0.1:${server.address().port}/?mini&image${GENERIC ? "&generic" : ""}`;
  const flags = [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=2",
    `--window-size=${WIDTH},${HEIGHT}`,
    "--virtual-time-budget=10000", // time for the report and the fonts to arrive
    `--screenshot=${OUT}`,
    ...(process.env.CI ? ["--no-sandbox"] : []), // the runner's Chrome cannot start its sandbox; the page is our own
    url,
  ];
  const run = await new Promise((done) => {
    // Not spawnSync: the page is served by this same process.
    import("node:child_process").then(({ spawn }) => {
      const child = spawn(browser(), flags, { stdio: "ignore" });
      const timer = setTimeout(() => child.kill(), 60_000);
      child.on("exit", (code) => (clearTimeout(timer), done(code)));
      child.on("error", () => (clearTimeout(timer), done(-1)));
    });
  });
  const made = existsSync(OUT) && statSync(OUT).mtimeMs > before && statSync(OUT).size > 8_000;
  if (!made) throw new Error(`the browser left no picture (exit ${run})`);
  console.log(`Wrote ${OUT} (${Math.round(statSync(OUT).size / 1024)} kB)`);
} finally {
  server.close();
}
