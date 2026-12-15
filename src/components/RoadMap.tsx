import type { LatLngBoundsExpression } from "leaflet";
import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import {
  CONDITION_COLOR,
  CONDITION_ORDER,
  ROUTINE_COLOR,
  URGENT_COLOR,
  ago,
  eventLabel,
  isUrgent,
} from "../conditions";
import type { Conditions, LatLon } from "../types";

const WAUSAU: LatLon = [44.9591, -89.6301];
const TEAL = "#3A867C";

interface Props {
  data: Conditions;
  areaId: string;
  now: number;
}

function FitToArea({ points }: { points: LatLon[] }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(points as LatLngBoundsExpression, { padding: [24, 24] });
  }, [map, points]);
  return null;
}

export function RoadMap({ data, areaId, now }: Props) {
  const dim = (item: { areas: string[] }) => (item.areas.includes(areaId) ? 1 : 0.3);
  const areaPoints = data.segments.filter((s) => s.areas.includes(areaId)).flatMap((s) => s.lines.flat());

  return (
    <section aria-label="Road conditions map">
      <h2>Map</h2>
      <MapContainer center={WAUSAU} zoom={9} scrollWheelZoom={false} className="map">
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
        <FitToArea points={areaPoints} />
        {data.segments.map((segment) => (
          <Polyline
            key={segment.id}
            positions={segment.lines}
            pathOptions={{
              color: CONDITION_COLOR[segment.condition],
              weight: 6,
              opacity: dim(segment),
            }}
          >
            <Popup>
              <strong>{segment.roadway}</strong> {segment.location}
              <br />
              {segment.condition} · surface: {segment.surface}
              <br />
              <span className="mono">Updated {ago(segment.updated, now)}</span>
            </Popup>
          </Polyline>
        ))}
        {data.cameras.map((camera) => (
          <CircleMarker
            key={`c${camera.id}`}
            center={[camera.lat, camera.lon]}
            radius={5}
            pathOptions={{ color: "#fff", weight: 1.5, fillColor: TEAL, opacity: dim(camera), fillOpacity: dim(camera) }}
          >
            <Popup>
              <strong>Camera:</strong> {camera.location}
              <br />
              <img className="popup-cam" src={camera.imageUrl} alt={`Traffic camera at ${camera.location}`} />
            </Popup>
          </CircleMarker>
        ))}
        {data.events.map((event) => (
          <CircleMarker
            key={`e${event.id}`}
            center={[event.lat, event.lon]}
            radius={isUrgent(event) ? 8 : 5}
            pathOptions={{
              color: "#fff",
              weight: isUrgent(event) ? 2 : 1.5,
              fillColor: isUrgent(event) ? URGENT_COLOR : ROUTINE_COLOR,
              opacity: dim(event),
              fillOpacity: dim(event),
            }}
          >
            <Popup>
              <strong>{eventLabel(event)}</strong>
              <br />
              {event.description}
            </Popup>
          </CircleMarker>
        ))}
      </MapContainer>
      <ul className="legend">
        {[...CONDITION_ORDER].reverse().map((condition) => (
          <li key={condition}>
            <span className="swatch" style={{ background: CONDITION_COLOR[condition] }} />
            {condition}
          </li>
        ))}
        <li>
          <span className="swatch swatch--dot" style={{ background: URGENT_COLOR }} />
          Crash or road closed
        </li>
        <li>
          <span className="swatch swatch--dot" style={{ background: ROUTINE_COLOR }} />
          Roadwork or scheduled closure
        </li>
        <li>
          <span className="swatch swatch--dot" style={{ background: TEAL }} />
          Camera
        </li>
      </ul>
    </section>
  );
}
