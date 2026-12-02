"use client";

import dynamic from "next/dynamic";
import { useCallback } from "react";
import { UseAgentUpdate, useAgent, useCopilotKit } from "@copilotkit/react-core/v2";
import { bilingual, useI18n } from "@/lib/i18n";
import type { Coords } from "@/lib/location";
import { hasLayers, readMap, values, type StopPoint } from "@/lib/map-state";

// Leaflet needs `window`, so the map itself is client-only.
const BusMap = dynamic(() => import("@/components/BusMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-zinc-200 dark:bg-zinc-800" />,
});

/**
 * The map half of the shared state demo. It renders `state.map`, which the agent's tools
 * write (streamed as AG-UI STATE_SNAPSHOT events), and writes back `selected_stop` when
 * the user clicks a stop - the agent reads it on the next message.
 */
export function MapPanel({ agentId, userCoords }: { agentId: string; userCoords: Coords | null }) {
  const { lang, t } = useI18n();
  const { copilotkit } = useCopilotKit();
  const { agent } = useAgent({
    agentId,
    updates: [UseAgentUpdate.OnStateChanged, UseAgentUpdate.OnRunStatusChanged],
  });
  const map = readMap(agent.state);
  const busy = agent.isRunning;

  const select = useCallback(
    (stop: StopPoint | null) => {
      const current = readMap(agent.state);
      if (current.selected_stop?.stop_id === stop?.stop_id) return;
      // Only the identifying fields: ETAs etc. belong to the agent's own layers.
      const selected_stop = stop && {
        stop_id: stop.stop_id,
        name_en: stop.name_en,
        name_tc: stop.name_tc,
        lat: stop.lat,
        lon: stop.lon,
      };
      agent.setState({ ...agent.state, map: { ...current, selected_stop } });
    },
    [agent],
  );

  const ask = useCallback(
    (message: string) => {
      if (agent.isRunning) return;
      agent.addMessage({ id: crypto.randomUUID(), role: "user", content: message });
      void copilotkit.runAgent({ agent });
    },
    [agent, copilotkit],
  );

  const actionsFor = useCallback(
    (stop: StopPoint) => {
      const [name] = bilingual(lang, stop.name_tc, stop.name_en);
      // Routes on the map that call here, those in the answer first; offer up to two.
      const answer = new Set(map.answer_routes ?? []);
      const routes = values(map.routes)
        .filter((r) => r.stops.some((s) => s.stop_id === stop.stop_id))
        .sort((a, b) => Number(answer.has(b.route)) - Number(answer.has(a.route)))
        .slice(0, 2);
      const actions = routes.map((r) => ({
        label: t.map.routeHere(r.route),
        message: t.map.routeHereMessage(r.route, bilingual(lang, r.dest_tc, r.dest_en)[0], name),
      }));
      return [...actions, { label: t.map.busesHere, message: t.map.busesHereMessage(name) }];
    },
    [lang, t, map.routes, map.answer_routes],
  );

  const [selectedName] = map.selected_stop ? bilingual(lang, map.selected_stop.name_tc, map.selected_stop.name_en) : [null];

  return (
    <div className="relative h-full w-full">
      <BusMap map={map} userCoords={userCoords} busy={busy} onSelect={select} actionsFor={actionsFor} onAsk={ask} />

      {/* What the agent will treat as "here" - the shared state, made visible. */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[1000] flex flex-wrap items-start justify-between gap-2">
        {selectedName ? (
          <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-zinc-900/85 py-1 pl-3 pr-1 text-xs text-white shadow">
            <span className="truncate">
              {t.map.selected}: <b>{selectedName}</b>
            </span>
            <button
              type="button"
              onClick={() => select(null)}
              aria-label={t.map.clearSelection}
              title={t.map.clearSelection}
              className="rounded-full px-1.5 text-white/70 hover:bg-white/15 hover:text-white"
            >
              ✕
            </button>
          </div>
        ) : (
          <span />
        )}
        {busy && (
          <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-kmb shadow dark:bg-zinc-900/90">
            {t.map.updating}
          </span>
        )}
      </div>

      {!hasLayers(map) && (
        <div className="pointer-events-none absolute inset-x-3 bottom-8 z-[1000] flex justify-center">
          <div className="rounded-xl bg-white/90 px-3 py-2 text-center text-xs text-zinc-600 shadow dark:bg-zinc-900/90 dark:text-zinc-300">
            {t.map.empty}
          </div>
        </div>
      )}
    </div>
  );
}
