import type { Condition, RoadEvent } from "./types";

// Worst first. Colors follow 511 Wisconsin's own map legend so readers see one system.
export const CONDITION_ORDER: Condition[] = [
  "Travel Not Advised",
  "Completely Covered",
  "Partially Covered",
  "Normal",
  "No Report",
];

export const CONDITION_COLOR: Record<Condition, string> = {
  Normal: "#23734A",
  "Partially Covered": "#2A63BD",
  "Completely Covered": "#C2328C",
  "Travel Not Advised": "#141414",
  "No Report": "#9A9A94",
};

// Text color that passes WCAG AA on each condition color.
export const CONDITION_TEXT: Record<Condition, string> = {
  Normal: "#fff",
  "Partially Covered": "#fff",
  "Completely Covered": "#fff",
  "Travel Not Advised": "#fff",
  "No Report": "#1f2a28",
};

export const EVENT_LABEL: Record<RoadEvent["type"], string> = {
  accidentsAndIncidents: "Crash or incident",
  closures: "Lane or ramp closure",
  roadwork: "Roadwork",
  specialEvents: "Special event",
};

// Crashes and unplanned full closures need attention now. Scheduled roadwork, even a
// full closure, is background: it is often overnight-only and its description says when.
export const isUrgent = (event: RoadEvent) =>
  !event.planned && (event.fullClosure || event.type === "accidentsAndIncidents");

export function eventLabel(event: RoadEvent): string {
  if (event.fullClosure) return event.planned ? "Scheduled closure" : "Road closed";
  return EVENT_LABEL[event.type];
}

export const URGENT_COLOR = "#C62828";
export const ROUTINE_COLOR = "#B26A00";

export function ago(unixSeconds: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs / 1000 - unixSeconds) / 60));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}
