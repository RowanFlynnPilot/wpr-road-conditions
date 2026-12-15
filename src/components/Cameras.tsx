import { useEffect, useRef } from "react";
import type { Camera } from "../types";
import { ChevronIcon, CloseIcon } from "./icons";

interface Props {
  cameras: Camera[];
  /** Changes when new data arrives, so stills are re-requested rather than served from cache. */
  stamp: number;
  openId: number | null;
  onOpen: (id: number | null) => void;
}

// Inside an auto-height iframe the "viewport" is the whole page, so a centered
// dialog can open far off screen. There, open it level with the reader's tap.
const EMBEDDED = window.parent !== window;
let lastPointerY = 0;
if (EMBEDDED) {
  window.addEventListener("pointerdown", (event) => (lastPointerY = event.pageY), true);
}

const src = (camera: Camera, stamp: number) => `${camera.imageUrl}?t=${stamp}`;

function Lightbox({ cameras, stamp, openId, onOpen }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const index = cameras.findIndex((c) => c.id === openId);
  const camera = cameras[index];

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (camera && !element.open) element.showModal();
    if (!camera && element.open) element.close();
  }, [camera]);

  const step = (by: number) => onOpen(cameras[(index + by + cameras.length) % cameras.length]!.id);

  return (
    <dialog
      ref={dialog}
      className="lightbox"
      style={EMBEDDED ? { top: Math.max(12, lastPointerY - 280), bottom: "auto", marginBlock: 0 } : undefined}
      aria-label={camera ? `Traffic camera at ${camera.location}` : "Traffic camera"}
      onClose={() => onOpen(null)}
      onClick={(event) => event.target === dialog.current && onOpen(null)}
      onKeyDown={(event) => {
        if (!camera) return;
        if (event.key === "ArrowRight") step(1);
        if (event.key === "ArrowLeft") step(-1);
      }}
    >
      {camera && (
        <figure>
          <img key={camera.id} src={src(camera, stamp)} alt={`Traffic camera at ${camera.location}`} />
          <figcaption>
            <span>
              <strong>{camera.location}</strong>
              <span className="lightbox__src">
                Latest still from 511 Wisconsin · {index + 1} of {cameras.length}
              </span>
            </span>
            <span className="lightbox__nav">
              <button type="button" onClick={() => step(-1)} aria-label="Previous camera">
                <ChevronIcon flip />
              </button>
              <button type="button" onClick={() => step(1)} aria-label="Next camera">
                <ChevronIcon />
              </button>
              <button type="button" onClick={() => onOpen(null)} aria-label="Close">
                <CloseIcon />
              </button>
            </span>
          </figcaption>
        </figure>
      )}
    </dialog>
  );
}

export function Cameras(props: Props) {
  const { cameras, stamp, onOpen } = props;
  if (cameras.length === 0) return null;
  return (
    <section aria-labelledby="cameras-title" className="section">
      <div className="section__head">
        <h2 id="cameras-title">Traffic cameras</h2>
        <p className="section__note">
          {cameras.length} {cameras.length === 1 ? "camera" : "cameras"} · tap to enlarge
        </p>
      </div>
      <ul className="cameras">
        {cameras.map((camera) => (
          <li key={camera.id}>
            <button type="button" className="camera" onClick={() => onOpen(camera.id)}>
              <img src={src(camera, stamp)} alt="" loading="lazy" />
              <span className="camera__name">{camera.location}</span>
            </button>
          </li>
        ))}
      </ul>
      <Lightbox {...props} />
    </section>
  );
}
