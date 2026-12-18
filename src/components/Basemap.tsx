import L from "leaflet";
import { useEffect, useState } from "react";
import { TileLayer, useMap } from "react-leaflet";
import { restyle } from "../basemapStyle";

/**
 * The map under the roads: OpenFreeMap's vector tiles (no key, no request limit), drawn by
 * MapLibre inside the Leaflet map and restyled in the page's own paper and spruce. The town
 * names the page draws itself are left out, so nothing is named twice. The renderer is loaded
 * only when a map is on the page; without WebGL, or if the style cannot be read, the map falls
 * back to OpenStreetMap's own tiles.
 */
const STYLE = "https://tiles.openfreemap.org/styles/positron";
const CREDIT =
  '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export function Basemap({ ownTowns }: { ownTowns: string[] }) {
  const map = useMap();
  const [fallback, setFallback] = useState(false);
  const names = ownTowns.join("|");

  useEffect(() => {
    let layer: L.Layer | null = null;
    let off = false;
    (async () => {
      try {
        const [{ default: maplibregl }, style] = await Promise.all([
          import("maplibre-gl"),
          fetch(STYLE).then((reply) => {
            if (!reply.ok) throw new Error(`style ${reply.status}`);
            return reply.json();
          }),
        ]);
        // The Leaflet bridge looks for the renderer on the window.
        (window as unknown as { maplibregl: unknown }).maplibregl = maplibregl;
        await import("@maplibre/maplibre-gl-leaflet");
        if (off) return;
        layer = (L as unknown as { maplibreGL: (options: object) => L.Layer }).maplibreGL({
          style: restyle(style, names ? names.split("|") : []),
          interactive: false,
          attributionControl: false,
        });
        layer.addTo(map);
        map.attributionControl?.addAttribution(CREDIT);
      } catch {
        if (!off) setFallback(true);
      }
    })();
    return () => {
      off = true;
      if (layer) {
        map.removeLayer(layer);
        map.attributionControl?.removeAttribution(CREDIT);
      }
    };
  }, [map, names]);

  if (!fallback) return null;
  return (
    <TileLayer
      className="tiles-base"
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    />
  );
}
