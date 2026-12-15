import type { Wx } from "../types";

const base = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const CLOUD = "M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 9.2 4.4 4.4 0 0 1 17.5 18Z";
const CLOUD_HIGH = "M7 14a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 5.2 4.4 4.4 0 0 1 17.5 14Z";

/** Weather glyph for one forecast hour. Decorative: the label is always printed too. */
export function WxIcon({ wx, day, size = 20 }: { wx: Wx; day: boolean; size?: number }) {
  const props = { ...base, width: size, height: size };
  switch (wx) {
    case "clear":
      return day ? (
        <svg {...props}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
        </svg>
      ) : (
        <svg {...props}>
          <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />
        </svg>
      );
    case "partly":
      return (
        <svg {...props}>
          {day ? (
            <path d="M8 5.5V4M3.5 10H2M4.6 6.6 3.5 5.5M11.4 6.6l1.1-1.1M5.2 11.4A3.5 3.5 0 0 1 10.6 7.6" />
          ) : (
            <path d="M12.5 3.5a4.5 4.5 0 0 0-5.6 5.6 4.5 4.5 0 0 1 5.6-5.6Z" />
          )}
          <path d="M9 20a3.5 3.5 0 0 1-.5-6.96A4.8 4.8 0 0 1 17.8 12 3.9 3.9 0 0 1 18 20Z" />
        </svg>
      );
    case "cloudy":
      return (
        <svg {...props}>
          <path d={CLOUD} />
        </svg>
      );
    case "snow":
      return (
        <svg {...props}>
          <path d={CLOUD_HIGH} />
          <path d="M8 18v.01M12 17v.01M16 18v.01M10 21v.01M14 21v.01" strokeWidth="2.4" />
        </svg>
      );
    case "rain":
      return (
        <svg {...props}>
          <path d={CLOUD_HIGH} />
          <path d="m8.5 17-1 3M12.5 17l-1 3M16.5 17l-1 3" />
        </svg>
      );
    case "mix":
      return (
        <svg {...props}>
          <path d={CLOUD_HIGH} />
          <path d="m8.5 17-1 3M16.5 17l-1 3" />
          <path d="M12 18v.01M12 21v.01" strokeWidth="2.4" />
        </svg>
      );
    case "ice":
      return (
        <svg {...props}>
          <path d={CLOUD_HIGH} />
          <path d="m8 17 1.2 2-1.2 2M12 17l1.2 2-1.2 2M16 17l1.2 2-1.2 2" />
        </svg>
      );
    case "fog":
      return (
        <svg {...props}>
          <path d="M4 9h16M6 13h12M4 17h16M8 5h8" />
        </svg>
      );
  }
}

export const CameraIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M4 8h3l1.5-2h7L17 8h3v11H4Z" />
    <circle cx="12" cy="13" r="3.2" />
  </svg>
);

export const WarningIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M12 4 2.8 19.5h18.4Z" />
    <path d="M12 10v4.5M12 17.2v.01" />
  </svg>
);

export const ConeIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M10 4h4l4 14H6ZM4 20h16M8.3 10h7.4M7.2 14h9.6" />
  </svg>
);

export const SnowflakeIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5" />
  </svg>
);

export const ArrowIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export const CloseIcon = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const ChevronIcon = ({ size = 22, flip = false }: { size?: number; flip?: boolean }) => (
  <svg {...base} width={size} height={size} style={flip ? { transform: "scaleX(-1)" } : undefined}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);
