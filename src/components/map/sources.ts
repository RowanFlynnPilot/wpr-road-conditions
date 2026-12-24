/** Where the map's pictures come from, and the fixed figures that go with them. */
export const STYLE = "https://tiles.openfreemap.org/styles/positron";
/** The same style as it stood on Dec 17, 2026, served by this site: used when the host's cannot be read. */
export const STYLE_COPY = `${import.meta.env.BASE_URL}basemap-style.json`;
/** A white dash that walks along a stretch where travel is not advised (MapLibre's own recipe). */
export const DASHES = [
  [0, 4, 3],
  [0.5, 4, 2.5],
  [1, 4, 2],
  [1.5, 4, 1.5],
  [2, 4, 1],
  [2.5, 4, 0.5],
  [3, 4, 0],
  [0, 0.5, 3, 3.5],
  [0, 1, 3, 3],
  [0, 1.5, 3, 2.5],
  [0, 2, 3, 2],
  [0, 2.5, 3, 1.5],
  [0, 3, 3, 1],
  [0, 3.5, 3, 0.5],
];
export const DASH_MS = 110;
export const FADE_MS = 400;
export const RADAR = "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png";
export const RADAR_CREDIT = 'Radar: <a href="https://mesonet.agron.iastate.edu/">Iowa Environmental Mesonet</a>';

// The last hour of radar, oldest first. IEM keeps each five-minute frame under its own layer name.
export const RADAR_FRAMES = [
  { layer: "-m50m", label: "50 min ago" },
  { layer: "-m40m", label: "40 min ago" },
  { layer: "-m30m", label: "30 min ago" },
  { layer: "-m20m", label: "20 min ago" },
  { layer: "-m10m", label: "10 min ago" },
  { layer: "", label: "Now" },
];
export const FRAME_MS = 550;
export const LAST_FRAME_MS = 1600;

// The Weather Prediction Center's winter storm severity index for the next three days, as one
// picture of the region: a fixed box, so every reader asks for the same image.
export const BOX = { south: 43.5, west: -92.4, north: 46.7, east: -87.0 };
export const BOX_CORNERS: [[number, number], [number, number], [number, number], [number, number]] = [
  [BOX.west, BOX.north],
  [BOX.east, BOX.north],
  [BOX.east, BOX.south],
  [BOX.west, BOX.south],
];
export const EARTH = 6378137;
export const mercator = (lat: number, lon: number) => ({
  x: (EARTH * lon * Math.PI) / 180,
  y: EARTH * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
});
export const IMPACT_URL = (() => {
  const a = mercator(BOX.south, BOX.west);
  const b = mercator(BOX.north, BOX.east);
  const width = 900;
  const height = Math.round((width * (b.y - a.y)) / (b.x - a.x));
  return (
    "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/wpc_wssi/MapServer/export" +
    `?bbox=${a.x},${a.y},${b.x},${b.y}&bboxSR=3857&imageSR=3857&size=${width},${height}` +
    "&layers=show:4&transparent=true&format=png32&f=image"
  );
})();
// The service's own legend colors.
export const IMPACT_KEY = [
  { label: "Winter weather area", color: "#d2dfe7" },
  { label: "Minor", color: "#faf5a3" },
  { label: "Moderate", color: "#f7962f" },
  { label: "Major", color: "#e61f26" },
  { label: "Extreme", color: "#7853a1" },
];

// The snow analysis from NOAA's snow center (NOHRSC), once a day: depth on the ground, in the
// same fixed box. Under 0.4 inch draws nothing. Colors and steps are the service's own legend.
export const DEPTH_URL = IMPACT_URL.replace("vector/rest/services/outlooks/wpc_wssi", "raster/rest/services/snow/NOHRSC_Snow_Analysis").replace("show:4", "show:3");
export const DEPTH_KEY = [
  { label: "Up to 2″", color: "#abc1bf" },
  { label: "2 to 4″", color: "#66c1c4" },
  { label: "4 to 10″", color: "#63a9cb" },
  { label: "10 to 20″", color: "#5079c8" },
  { label: "Over 20″", color: "#3c3fc2" },
];

export type Layer = "radar" | "impact" | "depth" | "reports" | "outages" | "cameras" | "temps" | "roadwork";

export const LAYERS: { id: Layer; label: string }[] = [
  { id: "radar", label: "Radar" },
  { id: "impact", label: "Storm impact" },
  { id: "depth", label: "Snow on the ground" },
  { id: "reports", label: "Snow reports" },
  { id: "outages", label: "Power outages" },
  { id: "cameras", label: "Cameras" },
  { id: "temps", label: "Temperatures" },
  { id: "roadwork", label: "Roadwork" },
];

/** Weather Service alerts by weight: a warning outranks a watch, which outranks an advisory. */
export const TIERS = ["warning", "watch", "advisory"] as const;
export type AlertTier = (typeof TIERS)[number];
export const alertTier = (event: string): AlertTier => (/Warning$/.test(event) ? "warning" : /Watch$/.test(event) ? "watch" : "advisory");
// A wash under the highways, never strong enough to compete with their condition colors.
export const ALERT_FILL: Record<AlertTier, { color: string; opacity: number }> = {
  warning: { color: "#b3261e", opacity: 0.2 },
  watch: { color: "#b26a00", opacity: 0.2 },
  advisory: { color: "#b26a00", opacity: 0.1 },
};
