"use client";

// Leaflet touches `window` on import, so this file is loaded with next/dynamic (ssr: false)
// from MapPanel. It only draws `map` and reports clicks; MapPanel owns the shared state.

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, ZoomControl, useMap } from "react-leaflet";
import { EtaList, RoutePlate } from "@/components/cards";
import { bilingual, useI18n } from "@/lib/i18n";
import type { Coords } from "@/lib/location";
import { routeStyles, values, visibleMap, type MapState, type RouteLayer, type RouteStyle, type StopArrivals, type StopPoint } from "@/lib/map-state";

const HK_CENTER: [number, number] = [22.33, 114.15];
const KMB_RED = "#e2001a";
// Lands Department basemap + labels (free, no key): https://portal.csdi.gov.hk
const TILES = "https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/wgs84/{z}/{x}/{y}.png";
const LABELS = (lang: "tc" | "en") => `https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/label/hk/${lang}/wgs84/{z}/{x}/{y}.png`;
const ATTRIBUTION = '<a href="https://api.portal.hkmapservice.gov.hk/disclaimer" target="_blank">&copy; Map from Lands Department</a>';

export type StopAction = { label: string; message: string };

type Props = {
  map: MapState;
  userCoords: Coords | null;
  busy: boolean;
  onSelect: (stop: StopPoint | null) => void;
  /** Quick questions offered in a stop's popup; sending one asks the agent. */
  actionsFor: (stop: StopPoint) => StopAction[];
  onAsk: (message: string) => void;
};

/** Re-fit the view whenever the agent draws something new (not when the user clicks). */
function FitToLayers({ map }: { map: MapState }) {
  const leaflet = useMap();
  const points = useMemo(() => {
    const pts: [number, number][] = [];
    values(map.routes).forEach((r) => r.stops.forEach((s) => pts.push([s.lat, s.lon])));
    [...values(map.stops), ...values(map.places), ...values(map.arrivals)].forEach((p) => pts.push([p.lat, p.lon]));
    return pts;
  }, [map.routes, map.stops, map.places, map.arrivals]);
  const arrivals = values(map.arrivals);
  const single = values(map.routes).length === 1 && arrivals.length === 1 ? arrivals[0] : null;
  // Fit only when the set of shown things changes (ETAs refreshing shouldn't move the map).
  const key = points.map((p) => p.join(",")).join(";");
  useEffect(() => {
    if (!points.length) return;
    // A route question about one stop: zoom to that stop, the route stays visible around it.
    if (single) {
      leaflet.flyTo([single.lat, single.lon], Math.max(leaflet.getZoom(), 15), { duration: 0.8 });
    } else if (points.length === 1) {
      leaflet.flyTo(points[0], 16, { duration: 0.8 });
    } else {
      leaflet.flyToBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 17, duration: 0.8 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures `points`
  }, [key, leaflet]);
  return null;
}

/** Leaflet measures its container once; tell it when the panel is resized or revealed. */
function ResizeWatcher() {
  const leaflet = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => leaflet.invalidateSize());
    observer.observe(leaflet.getContainer());
    return () => observer.disconnect();
  }, [leaflet]);
  return null;
}

/**
 * Which colour is which route; click one to zoom to it. Routes the answer didn't
 * recommend are listed (and drawn) only after "show other routes".
 */
function RouteLegend({ routes, styles, showOthers, onToggleOthers }: {
  routes: RouteLayer[];
  styles: Map<string, RouteStyle>;
  showOthers: boolean;
  onToggleOthers: () => void;
}) {
  const leaflet = useMap();
  const { lang, t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Clicks and scrolls on the legend shouldn't pan or zoom the map underneath.
    if (!ref.current) return;
    L.DomEvent.disableClickPropagation(ref.current);
    L.DomEvent.disableScrollPropagation(ref.current);
  }, [routes.length]);
  if (!routes.length) return null;
  const others = routes.filter((r) => styles.get(r.key)!.emphasis === "faded");
  const listed = routes.filter((r) => showOthers || styles.get(r.key)!.emphasis !== "faded");
  const rank = { strong: 0, normal: 1, faded: 2 };
  const sorted = listed.sort((a, b) => rank[styles.get(a.key)!.emphasis] - rank[styles.get(b.key)!.emphasis]);
  return (
    <div
      ref={ref}
      className="absolute bottom-6 left-2 z-[1000] max-h-[45%] max-w-[70%] overflow-y-auto rounded-xl bg-white/95 p-1 shadow dark:bg-zinc-900/95"
    >
      {sorted.map((r) => {
        const style = styles.get(r.key)!;
        const [dest] = bilingual(lang, r.dest_tc, r.dest_en);
        return (
          <button
            key={r.key}
            type="button"
            onClick={() => leaflet.flyToBounds(L.latLngBounds(r.stops.map((s) => [s.lat, s.lon])), { padding: [32, 32], duration: 0.8 })}
            className={`flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
              style.emphasis === "faded" ? "opacity-50" : ""
            }`}
          >
            <span className="h-1.5 w-5 shrink-0 rounded-full" style={{ background: style.color }} />
            <RoutePlate route={r.route} size="sm" />
            <span className="truncate text-zinc-600 dark:text-zinc-300">→ {dest}</span>
          </button>
        );
      })}
      {others.length > 0 && (
        <button
          type="button"
          onClick={onToggleOthers}
          className="w-full rounded-lg px-1.5 py-1 text-left text-xs text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        >
          {showOthers ? t.map.hideOthers : t.map.showOthers(others.length)}
        </button>
      )}
    </div>
  );
}

function etaBadgeIcon(stop: StopArrivals, label: (minutes: number | null) => string, side: "left" | "right") {
  const next = stop.routes
    .map((r) => ({ route: r.route, eta: r.etas.find((e) => e.time !== null) }))
    .filter((r) => r.eta)
    .sort((a, b) => (a.eta!.minutes ?? 99) - (b.eta!.minutes ?? 99))
    // A stop can list a route twice (e.g. two service variants): keep its soonest bus.
    .filter((r, i, all) => all.findIndex((o) => o.route === r.route) === i)
    .slice(0, 2);
  const rows = next.length
    ? next.map((r) => `<div><b>${escapeHtml(r.route)}</b> ${escapeHtml(label(r.eta!.minutes))}</div>`).join("")
    : `<div>–</div>`;
  return L.divIcon({
    className: "",
    html: `<div class="map-eta-badge map-eta-badge--${side}">${rows}</div>`,
    iconSize: undefined,
    iconAnchor: side === "right" ? [-12, 18] : [12, 18],
  });
}

const PIN_ICON = L.divIcon({ className: "", html: '<div class="map-pin">📍</div>', iconSize: [28, 28], iconAnchor: [14, 28] });

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function StopPopup({ stop, arrivals, actions, busy, onAsk }: {
  stop: StopPoint;
  arrivals: StopArrivals | null;
  actions: StopAction[];
  busy: boolean;
  onAsk: (message: string) => void;
}) {
  const { lang, t } = useI18n();
  const [name, alt] = bilingual(lang, stop.name_tc, stop.name_en);
  return (
    <div className="w-60 space-y-2 font-sans text-sm">
      <div>
        <div className="font-bold">{name}</div>
        <div className="text-xs text-zinc-500">{alt}</div>
      </div>
      {arrivals && (
        <div className="max-h-56 space-y-1.5 overflow-y-auto">
          {arrivals.routes.map((r, i) => (
            <div key={i} className="flex items-start gap-2">
              <RoutePlate route={r.route} size="sm" />
              <div className="min-w-0 flex-1 text-xs">
                <EtaList etas={r.etas} />
              </div>
            </div>
          ))}
          <div className="text-[11px] text-zinc-500">{t.updated(arrivals.now)}</div>
        </div>
      )}
      <div className="flex flex-col gap-1.5 pt-1">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            disabled={busy}
            onClick={() => onAsk(a.message)}
            className="rounded-lg bg-kmb px-2.5 py-1.5 text-left text-xs font-semibold text-white hover:bg-kmb-dark disabled:opacity-50"
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function BusMap({ map: state, userCoords, busy, onSelect, actionsFor, onAsk }: Props) {
  const { lang, t } = useI18n();
  const styles = useMemo(() => routeStyles(state), [state]);
  // "Show other routes" lasts until the next answer.
  const answerKey = (state.answer_routes ?? []).join(",");
  const [others, setOthers] = useState({ answer: answerKey, show: false });
  const showOthers = others.answer === answerKey && others.show;
  // Everything below draws only the visible part of the shared map.
  const map = useMemo(() => visibleMap(state, styles, showOthers), [state, styles, showOthers]);
  const selectedId = map.selected_stop?.stop_id;
  const arrivals = map.arrivals ?? {};
  // Faded routes first, so the routes the answer uses are drawn on top.
  const routes = useMemo(() => {
    const rank = { faded: 0, normal: 1, strong: 2 };
    return values(map.routes).sort((a, b) => rank[styles.get(a.key)!.emphasis] - rank[styles.get(b.key)!.emphasis]);
  }, [map.routes, styles]);
  // Badges of nearby stops would overlap: stops west of the middle get theirs on the left.
  const lons = Object.values(arrivals).map((a) => a.lon).sort((a, b) => a - b);
  const midLon = lons.length > 1 ? (lons[0] + lons[lons.length - 1]) / 2 : Infinity;

  // One marker per stop: route stops, then search/nearby stops, then stops with
  // arrivals and the selected stop if they aren't on the map already.
  const stopMarkers = useMemo(() => {
    const seen = new Map<string, StopPoint & { routeKey?: string; seq?: number }>();
    // A stop on several routes takes the colour of the most prominent one (drawn last).
    // Routes the answer didn't use are just a faint line, without stop markers.
    routes
      .filter((r) => styles.get(r.key)!.emphasis !== "faded")
      .forEach((r) => r.stops.forEach((s) => seen.set(s.stop_id, { ...s, routeKey: r.key })));
    values(map.stops).forEach((s) => seen.set(s.stop_id, { ...seen.get(s.stop_id), ...s }));
    for (const s of [...Object.values(map.arrivals ?? {}), map.selected_stop]) {
      if (s && !seen.has(s.stop_id)) seen.set(s.stop_id, s);
    }
    // SVG paints in order: stops with arrivals or the selection go last so they stay
    // clickable where stops overlap (e.g. both sides of a road).
    const important = (s: StopPoint) => s.stop_id === map.selected_stop?.stop_id || !!map.arrivals?.[s.stop_id];
    return [...seen.values()].sort((a, b) => Number(important(a)) - Number(important(b)));
  }, [routes, styles, map.stops, map.arrivals, map.selected_stop]);

  const handlers = (stop: StopPoint) => ({ click: () => onSelect(stop) });

  return (
    <MapContainer center={HK_CENTER} zoom={11} className="h-full w-full" zoomControl={false}>
      {/* Bottom-right: the top of the map is kept for the selected-stop chip. */}
      <ZoomControl position="bottomright" />
      <TileLayer url={TILES} attribution={ATTRIBUTION} maxZoom={19} maxNativeZoom={18} />
      <TileLayer key={lang} url={LABELS(lang === "zh" ? "tc" : "en")} maxZoom={19} maxNativeZoom={18} />
      <FitToLayers map={map} />
      <ResizeWatcher />

      {Object.entries(map.areas ?? {}).map(([key, area]) => (
        <Circle
          key={key}
          center={[area.lat, area.lon]}
          radius={area.radius_m}
          pathOptions={{ color: KMB_RED, weight: 1.5, dashArray: "6 6", fillOpacity: 0.05 }}
        />
      ))}

      {routes.map((r) => {
        const { color, emphasis } = styles.get(r.key)!;
        return (
          <Polyline
            key={r.key}
            positions={r.stops.map((s) => [s.lat, s.lon] as [number, number])}
            pathOptions={
              emphasis === "faded"
                ? { color, weight: 3, opacity: 0.55, dashArray: "4 8" }
                : { color, weight: emphasis === "strong" ? 6 : 5, opacity: emphasis === "strong" ? 0.9 : 0.75 }
            }
          />
        );
      })}
      <RouteLegend
        routes={values(state.routes)}
        styles={styles}
        showOthers={showOthers}
        onToggleOthers={() => setOthers({ answer: answerKey, show: !showOthers })}
      />

      {userCoords && (
        <CircleMarker
          center={[userCoords.latitude, userCoords.longitude]}
          radius={7}
          pathOptions={{ color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }}
        >
          <Tooltip direction="top">{t.map.you}</Tooltip>
        </CircleMarker>
      )}

      {stopMarkers.map((s) => {
        const selected = s.stop_id === selectedId;
        const hasEtas = s.stop_id in arrivals;
        const route = s.routeKey ? styles.get(s.routeKey) : undefined;
        const color = route && !hasEtas ? route.color : KMB_RED;
        const [name] = bilingual(lang, s.name_tc, s.name_en);
        return (
          <CircleMarker
            key={s.stop_id}
            center={[s.lat, s.lon]}
            radius={selected || hasEtas ? 9 : route ? 5 : 7}
            eventHandlers={handlers(s)}
            pathOptions={{
              color: selected ? "#111827" : color,
              weight: selected ? 4 : 2,
              fillColor: route && !hasEtas ? "#ffffff" : color,
              fillOpacity: 1,
            }}
          >
            <Tooltip direction="top" offset={[0, -6]}>
              {s.seq ? `${s.seq}. ` : ""}
              {name}
              {s.distance_m !== undefined ? ` · ${t.meters(s.distance_m)}` : ""}
            </Tooltip>
            <Popup>
              <StopPopup
                stop={s}
                arrivals={arrivals[s.stop_id] ?? null}
                actions={actionsFor(s)}
                busy={busy}
                onAsk={onAsk}
              />
            </Popup>
          </CircleMarker>
        );
      })}

      {Object.values(arrivals).map((a) => (
        <Marker
          key={`eta-${a.stop_id}`}
          position={[a.lat, a.lon]}
          icon={etaBadgeIcon(a, (m) => (m === 0 ? t.arriving : t.minutes(m ?? 0)), a.lon < midLon ? "left" : "right")}
          interactive={false}
        />
      ))}

      {Object.entries(map.places ?? {}).map(([key, place]) => (
        <Marker key={key} position={[place.lat, place.lon]} icon={PIN_ICON}>
          {/* Always labelled, unless arrival badges need the room. */}
          <Tooltip key={String(lons.length > 0)} direction="top" offset={[0, -26]} permanent={!lons.length}>
            {bilingual(lang, place.name_tc, place.name_en)[0]}
          </Tooltip>
        </Marker>
      ))}
    </MapContainer>
  );
}
