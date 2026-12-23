/** Inches an hour, lightest first. One hue, light to dark: the darker the cell, the harder it snows. */
export const SNOW_STEPS = [
  { upTo: 0.1, label: "Under 0.1″ an hour", color: "#cfe3de" },
  { upTo: 0.25, label: "0.1 to 0.25″", color: "#8fc0b6" },
  { upTo: 0.5, label: "0.25 to 0.5″", color: "#3a867c" },
  { upTo: Infinity, label: "Over 0.5″", color: "#16302c" },
];
export const ICE_COLOR = "#b26a00";
/** Less than this in an hour is not drawn as snow. */
export const TRACE = 0.01;

export const snowStep = (inches: number) => SNOW_STEPS.findIndex((step) => inches < step.upTo);
