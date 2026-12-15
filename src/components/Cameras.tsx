import type { Camera } from "../types";

export function Cameras({ cameras }: { cameras: Camera[] }) {
  if (cameras.length === 0) return null;
  return (
    <section aria-label="Traffic cameras">
      <h2>Traffic cameras</h2>
      <ul className="cameras">
        {cameras.map((camera) => (
          <li key={camera.id}>
            <figure>
              <img src={camera.imageUrl} alt={`Traffic camera at ${camera.location}`} loading="lazy" />
              <figcaption>{camera.location}</figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
