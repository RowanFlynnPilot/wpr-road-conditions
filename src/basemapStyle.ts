/** Kept from the style's labels: other places, water and highway shields. Street names go. */
const DROPPED = /^(highway-name|airport|label_country|label_state)/;

const PAINT: Record<string, Record<string, unknown>> = {
  background: { "background-color": "#f3eee3" },
  park: { "fill-color": "#e6e8d8" },
  landcover_wood: { "fill-color": "#e3e7d6", "fill-opacity": 0.7 },
  landuse_residential: { "fill-color": "#ece6d8" },
  building: { "fill-color": "#e6dfd0" },
  water: { "fill-color": "#c3d5d6" },
  waterway: { "line-color": "#b4cbcd" },
  highway_minor: { "line-color": "#e6dfd0" },
  highway_major_casing: { "line-color": "#d8d0bf" },
  highway_major_subtle: { "line-color": "#ddd5c5" },
  highway_motorway_casing: { "line-color": "#cfc6b3" },
  highway_motorway_subtle: { "line-color": "#d8d0bf" },
  highway_motorway_bridge_casing: { "line-color": "#cfc6b3" },
  boundary_3: { "line-color": "#c9bfa9" },
};

const SHIELDS_FROM = 8;

interface StyleLayer {
  id: string;
  type: string;
  source?: string;
  filter?: unknown;
  minzoom?: number;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
}

/** The published style, recolored, with the page's own towns and the street names removed. */
export function restyle(style: { layers: StyleLayer[] }, ownTowns: string[]) {
  const layers = style.layers
    .filter((layer) => !DROPPED.test(layer.id) && layer.source !== "ne2_shaded")
    .map((layer) => {
      const next: StyleLayer = { ...layer, paint: { ...layer.paint, ...PAINT[layer.id] } };
      if (layer.type === "symbol") {
        next.paint = { ...next.paint, "text-color": layer.id.includes("water") ? "#6f9296" : "#857c6b", "text-halo-color": "#f6f2e9" };
      }
      if (layer.id.includes("shield")) {
        // Highway numbers from the regional view on, a little larger and darker than the place names.
        next.minzoom = Math.min(layer.minzoom ?? SHIELDS_FROM, SHIELDS_FROM);
        next.paint = { ...next.paint, "text-color": "#4a4335" };
        next.layout = { ...layer.layout, "text-size": 11 };
      }
      if (/^label_(city|town|village|other)/.test(layer.id)) {
        const mine = ["!", ["in", ["get", "name"], ["literal", ownTowns]]];
        next.filter = layer.filter ? ["all", layer.filter, mine] : mine;
      }
      return next;
    });
  return { ...style, layers };
}
