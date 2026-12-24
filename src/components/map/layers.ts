import type { FeatureCollection } from "geojson";
import type { Map as GLMap } from "maplibre-gl";
import { DASHES } from "./sources";

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/**
 * The map's own layers, added once: county outlines, the highways (a casing and a color line
 * for whole stretches and for the parts a route drives), the replay's fade, the moving dash
 * and the wide line that takes the pointer. All go under `labels`, the base map's first label
 * layer, so names and shields stay readable.
 */
export function addLayers(gl: GLMap, labels: string | undefined) {
  gl.addSource("counties", { type: "geojson", data: EMPTY });
  gl.addLayer({ id: "counties-fill", type: "fill", source: "counties", paint: { "fill-color": ["get", "fill"], "fill-opacity": ["get", "wash"] } }, labels);
  gl.addLayer(
    {
      id: "counties-line",
      type: "line",
      source: "counties",
      filter: ["!=", ["get", "name"], "Marathon"],
      paint: { "line-color": "#16302c", "line-opacity": 0.32, "line-width": 1, "line-dasharray": [3, 5] },
    },
    labels,
  );
  gl.addLayer(
    {
      id: "counties-home",
      type: "line",
      source: "counties",
      filter: ["==", ["get", "name"], "Marathon"],
      paint: { "line-color": "#16302c", "line-opacity": 0.5, "line-width": 2 },
    },
    labels,
  );
  const round = { "line-cap": "round", "line-join": "round" } as const;
  for (const source of ["roads", "parts"]) {
    gl.addSource(source, { type: "geojson", data: EMPTY, promoteId: "id" });
    gl.addLayer(
      {
        id: `${source}-casing`,
        type: "line",
        source,
        layout: { ...round, "line-sort-key": ["get", "sort"] },
        paint: {
          "line-color": ["case", ["get", "previewed"], "#16302c", "#ffffff"],
          "line-width": ["case", ["get", "previewed"], 11, 9],
          "line-opacity": ["case", ["get", "previewed"], 0.9, ["get", "lit"], 0.95, 0.35],
        },
      },
      labels,
    );
    gl.addLayer(
      {
        id: source,
        type: "line",
        source,
        layout: { ...round, "line-sort-key": ["get", "sort"] },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 8, 5],
          "line-opacity": ["case", ["any", ["get", "previewed"], ["get", "lit"]], 1, 0.28],
        },
      },
      labels,
    );
  }
  // Stretches a just-arrived report changed: a dark outline either side, the road's color left showing.
  gl.addSource("flash", { type: "geojson", data: EMPTY });
  gl.addLayer(
    {
      id: "roads-flash",
      type: "line",
      source: "flash",
      layout: round,
      paint: { "line-color": "#16302c", "line-width": 2.5, "line-gap-width": 7, "line-opacity": 0.9, "line-opacity-transition": { duration: 600 } },
    },
    labels,
  );
  // The colors a replay frame has just left, fading out over the new ones.
  gl.addSource("fade", { type: "geojson", data: EMPTY });
  gl.addLayer(
    { id: "roads-fade", type: "line", source: "fade", layout: round, paint: { "line-color": ["get", "color"], "line-width": 5, "line-opacity": 0 } },
    labels,
  );
  gl.addLayer(
    {
      id: "roads-alert",
      type: "line",
      source: "roads",
      filter: ["get", "alert"],
      layout: { "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": 2, "line-opacity": ["case", ["get", "lit"], 0.9, 0.3], "line-dasharray": DASHES[0]! },
    },
    labels,
  );
  // A wide, all but invisible line over each stretch: an easier target than five pixels.
  gl.addLayer({ id: "roads-hit", type: "line", source: "roads", layout: round, paint: { "line-color": "#000", "line-opacity": 0.01, "line-width": 18 } });
}
