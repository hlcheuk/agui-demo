// The map shared with the agent as AG-UI state (see src/agui_demo/map_state.py).
// The agent's tools draw the layers; the UI writes only `selected_stop`.

import type { Eta } from "@/components/cards";

export type StopPoint = {
  stop_id: string;
  name_en: string;
  name_tc: string;
  lat: number;
  lon: number;
  distance_m?: number;
};

export type RouteLayer = {
  key: string;
  route: string;
  direction: string;
  service_type: string;
  orig_en: string;
  orig_tc: string;
  dest_en: string;
  dest_tc: string;
  stops: (StopPoint & { seq: number })[];
};

export type StopArrivals = StopPoint & {
  now: string;
  routes: { route: string; destination_en: string; destination_tc: string; etas: Eta[] }[];
};

export type Place = { name_en: string; name_tc: string; lat: number; lon: number };
export type Area = { lat: number; lon: number; radius_m: number };

/** Layers are keyed collections: everything drawn while answering one question adds up. */
export type MapState = {
  routes?: Record<string, RouteLayer> | null;
  stops?: Record<string, StopPoint> | null;
  areas?: Record<string, Area> | null;
  places?: Record<string, Place> | null;
  arrivals?: Record<string, StopArrivals> | null;
  /** Route numbers the agent's answer mentions (the rest were only looked up). */
  answer_routes?: string[] | null;
  selected_stop?: StopPoint | null;
};

/** The map out of the agent's full state snapshot. */
export function readMap(state: unknown): MapState {
  const map = (state as { map?: MapState } | undefined)?.map;
  return map && typeof map === "object" ? map : {};
}

export const values = <T>(layer: Record<string, T> | null | undefined): T[] => Object.values(layer ?? {});

export function hasLayers(map: MapState): boolean {
  const layers: (Record<string, unknown> | null | undefined)[] = [map.routes, map.stops, map.areas, map.places, map.arrivals];
  return layers.some((l) => values(l).length > 0) || !!map.selected_stop;
}

// KMB red first; the rest are distinct on the light basemap.
const ROUTE_COLORS = ["#e2001a", "#2563eb", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#ca8a04", "#db2777"];

export type RouteStyle = { color: string; emphasis: "normal" | "strong" | "faded" };

/** Colour per route (in the order the agent looked them up) and whether the answer used it. */
export function routeStyles(map: MapState): Map<string, RouteStyle> {
  const answer = new Set(map.answer_routes ?? []);
  const styles = new Map<string, RouteStyle>();
  values(map.routes).forEach((r, i) => {
    const emphasis = !answer.size ? "normal" : answer.has(r.route) ? "strong" : "faded";
    styles.set(r.key, { color: ROUTE_COLORS[i % ROUTE_COLORS.length], emphasis });
  });
  return styles;
}
