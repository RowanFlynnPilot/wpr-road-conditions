import { useState } from "react";
import type { Area, Camera } from "../../types";

/** The camera's current picture, fetched only when its pin is pointed at. */
export function CameraPeek({ camera, stamp }: { camera: Camera; stamp: number }) {
  const [offline, setOffline] = useState(false);
  return (
    <span className="peek">
      {offline ? (
        <span className="peek__off">Camera offline</span>
      ) : (
        <img
          src={`${camera.imageUrl}?t=${stamp}`}
          alt=""
          width={176}
          height={130}
          // A camera that is down answers with a large "not available" card.
          onLoad={(event) => setOffline(event.currentTarget.naturalWidth >= 1000)}
          onError={() => setOffline(true)}
        />
      )}
      <span className="peek__name">{camera.location}</span>
      <span className="peek__hint">Click for live video</span>
    </span>
  );
}

/** The routes that use a stretch, as buttons in its popup: the map picks a card too. */
export function RouteLinks({ routes, onSelect }: { routes: Area[]; onSelect: (id: string) => void }) {
  if (routes.length === 0) return null;
  return (
    <div className="popup__routes">
      <p>{routes.length === 1 ? "On the route" : "On the routes"}</p>
      {routes.map((route) => (
        <button key={route.id} type="button" onClick={() => onSelect(route.id)}>
          {route.label}
        </button>
      ))}
    </div>
  );
}
