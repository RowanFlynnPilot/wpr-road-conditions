export type Condition =
  | "Normal"
  | "Partially Covered"
  | "Completely Covered"
  | "Travel Not Advised"
  | "No Report";

export type LatLon = [number, number];

export interface Area {
  id: string;
  label: string;
  via: string;
  worst: Condition;
  miles: Record<Condition, number>;
  updated: number;
  closureCount: number;
  scheduledClosureCount: number;
  incidentCount: number;
  alertCount: number;
}

export interface Segment {
  id: number;
  roadway: string;
  location: string;
  condition: Condition;
  surface: string;
  areas: string[];
  miles: number;
  updated: number;
  lines: LatLon[][];
}

export interface RoadEvent {
  id: number;
  type: "roadwork" | "closures" | "accidentsAndIncidents" | "specialEvents";
  roadway: string;
  description: string;
  county: string | null;
  fullClosure: boolean;
  planned: boolean;
  lat: number;
  lon: number;
  areas: string[];
  updated: number;
}

export interface Camera {
  id: number;
  roadway: string;
  location: string;
  lat: number;
  lon: number;
  areas: string[];
  imageUrl: string;
}

export interface Alert {
  id: string;
  event: string;
  headline: string;
  severity: string;
  counties: string[];
  areas: string[];
  ends: string;
  instruction: string | null;
}

export interface Conditions {
  generatedAt: number;
  areas: Area[];
  segments: Segment[];
  events: RoadEvent[];
  cameras: Camera[];
  alerts: Alert[];
}
