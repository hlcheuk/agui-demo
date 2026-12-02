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

export type MapState = {
  route?: RouteLayer | null;
  stops?: StopPoint[] | null;
  area?: { lat: number; lon: number; radius_m: number } | null;
  place?: { name_en: string; name_tc: string; lat: number; lon: number } | null;
  /** Stops whose arrivals were checked for the current question, by stop_id. */
  arrivals?: Record<string, StopArrivals> | null;
  selected_stop?: StopPoint | null;
};

/** The map out of the agent's full state snapshot. */
export function readMap(state: unknown): MapState {
  const map = (state as { map?: MapState } | undefined)?.map;
  return map && typeof map === "object" ? map : {};
}

export function hasLayers(map: MapState): boolean {
  return !!(map.route || map.stops?.length || map.place || map.arrivals || map.area || map.selected_stop);
}
