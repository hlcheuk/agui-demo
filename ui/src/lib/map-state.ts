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

/**
 * The part of the shared map that is drawn. The state keeps everything the agent found;
 * once routes are on the map they are the subject, so:
 * - routes the answer didn't recommend ("faded") are hidden unless `showOthers`;
 * - only stops those routes pass (plus the selected stop) are shown, so nearby-stop
 *   results and their search circles go, and ETA badges list only those routes.
 * Without routes (e.g. "buses near me") everything is shown.
 */
export function visibleMap(map: MapState, styles: Map<string, RouteStyle>, showOthers: boolean): MapState {
  const routes = values(map.routes);
  const main = routes.filter((r) => styles.get(r.key)?.emphasis !== "faded");
  if (!main.length) return map;
  const shown = showOthers ? routes : main;
  const onRoute = new Set(main.flatMap((r) => r.stops.map((s) => s.stop_id)));
  const numbers = new Set(main.map((r) => r.route));
  const keep = <T>(layer: Record<string, T> | null | undefined, ok: (item: T) => boolean) =>
    Object.fromEntries(Object.entries(layer ?? {}).filter(([, item]) => ok(item)));
  const arrivals = Object.fromEntries(
    Object.entries(map.arrivals ?? {})
      .filter(([id]) => onRoute.has(id))
      .map(([id, a]) => [id, { ...a, routes: a.routes.filter((r) => numbers.has(r.route)) }] as const)
      .filter(([, a]) => a.routes.length > 0),
  );
  return {
    ...map,
    routes: Object.fromEntries(shown.map((r) => [r.key, r])),
    stops: keep(map.stops, (s) => onRoute.has(s.stop_id)),
    areas: null,
    arrivals,
  };
}

/**
 * Whether the answer used each route, and its colour: recommended routes first (in the
 * order the agent looked them up), so the journey gets KMB red and the clearest colours.
 */
export function routeStyles(map: MapState): Map<string, RouteStyle> {
  const answer = new Set(map.answer_routes ?? []);
  const emphasis = (r: RouteLayer): RouteStyle["emphasis"] => (!answer.size ? "normal" : answer.has(r.route) ? "strong" : "faded");
  const ordered = values(map.routes).sort((a, b) => Number(emphasis(a) === "faded") - Number(emphasis(b) === "faded"));
  return new Map(ordered.map((r, i) => [r.key, { color: ROUTE_COLORS[i % ROUTE_COLORS.length], emphasis: emphasis(r) }]));
}
