import { useEffect, useRef, useState } from "react";
import type { Camera } from "../types";
import { ChevronIcon, CloseIcon } from "./icons";

interface Props {
  cameras: Camera[];
  /** Changes when new data arrives, so stills are re-requested rather than served from cache. */
  stamp: number;
  /** True when the route has no camera of its own and these are the nearest on other highways. */
  borrowed?: boolean;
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

// WisDOT publishes a working camera at 352x259. When a camera is down, 511WI
// serves a 1920x1166 "stream not available" card at the same address instead,
// so the size of what loaded says whether the camera is working.
const isOffline = (image: HTMLImageElement) => image.naturalWidth >= 1000;

// How long to wait for the first frame before settling for the still.
const STREAM_TIMEOUT_MS = 12_000;

type Playback = "connecting" | "live" | "still";

/** The camera's live stream, with the latest still as its poster and its fallback. */
function Media({ camera, still, onState }: { camera: Camera; still: string; onState: (state: Playback) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(!camera.videoUrl);
  const alt = `Traffic camera at ${camera.location}`;

  useEffect(() => {
    const element = video.current;
    const url = camera.videoUrl;
    if (!element || !url) {
      onState("still");
      return;
    }
    let cancelled = false;
    let teardown = () => {};
    const fail = () => {
      if (cancelled) return;
      setFailed(true);
      onState("still");
    };
    onState("connecting");
    const timer = setTimeout(fail, STREAM_TIMEOUT_MS);
    const playing = () => {
      clearTimeout(timer);
      if (!cancelled) onState("live");
    };
    element.addEventListener("playing", playing);

    // hls.js is only fetched when a camera is opened; it never loads with the page.
    import("hls.js")
      .then(({ default: Hls }) => {
        if (cancelled) return;
        if (Hls.isSupported()) {
          const hls = new Hls({ lowLatencyMode: false });
          teardown = () => hls.destroy();
          hls.on(Hls.Events.ERROR, (_event, data) => data.fatal && fail());
          hls.loadSource(url);
          hls.attachMedia(element);
        } else if (element.canPlayType("application/vnd.apple.mpegurl")) {
          // iPhones before iOS 17.1 play HLS themselves and have no MediaSource.
          element.src = url;
          element.addEventListener("error", fail);
        } else {
          fail();
        }
        element.play().catch(() => {});
      })
      .catch(fail);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      element.removeEventListener("playing", playing);
      element.removeEventListener("error", fail);
      teardown();
    };
  }, [camera.videoUrl, onState]);

  if (failed) return <img src={still} alt={alt} />;
  return <video ref={video} poster={still} muted autoPlay playsInline aria-label={`Live video: ${alt}`} />;
}

const STATUS: Record<Playback, string> = {
  connecting: "Connecting to live video",
  live: "Live video from 511 Wisconsin",
  still: "Latest still from 511 Wisconsin",
};

function Lightbox({ cameras, stamp, openId, onOpen }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const index = cameras.findIndex((c) => c.id === openId);
  const camera = cameras[index];
  const [playback, setPlayback] = useState<Playback>("still");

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
          <Media key={camera.id} camera={camera} still={src(camera, stamp)} onState={setPlayback} />
          <figcaption>
            <span>
              <strong>{camera.location}</strong>
              <span className="lightbox__src" aria-live="polite">
                {playback === "live" && <i className="lightbox__live" aria-hidden="true" />}
                {STATUS[playback]} · {index + 1} of {cameras.length}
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
  const { cameras, stamp, openId, onOpen, borrowed } = props;
  // Cameras whose still came back as 511WI's "stream not available" card.
  const [offline, setOffline] = useState<ReadonlySet<number>>(new Set());
  if (cameras.length === 0) return null;

  const check = (camera: Camera, image: HTMLImageElement) => {
    const down = isOffline(image);
    setOffline((current) => {
      if (down === current.has(camera.id)) return current;
      const next = new Set(current);
      if (down) next.add(camera.id);
      else next.delete(camera.id);
      return next;
    });
  };

  const working = cameras.filter((camera) => !offline.has(camera.id));
  const down = cameras.filter((camera) => offline.has(camera.id));
  // A camera opened from the map may be one of the offline ones; show it rather than nothing.
  const viewable = working.some((camera) => camera.id === openId) ? working : cameras;
  const live = working.some((camera) => camera.videoUrl);

  return (
    <section aria-labelledby="cameras-title" className="section">
      <div className="section__head">
        <h2 id="cameras-title">Traffic cameras</h2>
        <p className="section__note">
          {working.length} {working.length === 1 ? "camera" : "cameras"}
          {down.length > 0 && ` · ${down.length} offline`} · tap {live ? "for live video" : "to enlarge"}
        </p>
      </div>
      {borrowed && (
        <p className="cameras__borrowed">
          WisDOT has no cameras on this route. These are the nearest ones, on other highways.
        </p>
      )}
      <ul className="cameras">
        {working.map((camera) => (
          <li key={camera.id}>
            <button type="button" className="camera" onClick={() => onOpen(camera.id)}>
              <span className="camera__frame">
                <img src={src(camera, stamp)} alt="" loading="lazy" onLoad={(event) => check(camera, event.currentTarget)} />
                {camera.videoUrl && <span className="camera__live">Live</span>}
              </span>
              <span className="camera__name">{camera.location}</span>
            </button>
          </li>
        ))}
      </ul>
      {/* Keep asking for the offline ones, unseen, so a camera that comes back reappears. */}
      {down.map((camera) => (
        <img key={camera.id} src={src(camera, stamp)} alt="" hidden onLoad={(event) => check(camera, event.currentTarget)} />
      ))}
      <Lightbox {...props} cameras={viewable} />
    </section>
  );
}
