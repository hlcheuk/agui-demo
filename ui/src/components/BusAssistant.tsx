"use client";

import "@copilotkit/react-core/v2/styles.css";
import { useState, useSyncExternalStore } from "react";
import {
  CopilotChat,
  CopilotKitProvider,
  UseAgentUpdate,
  useAgent,
  useAgentContext,
  useConfigureSuggestions,
  useRenderTool,
} from "@copilotkit/react-core/v2";
import { z } from "zod";
import {
  BusEtaCard,
  FareCard,
  NearbyStopsCard,
  StopEtaCard,
  type BusEta,
  type Fare,
  type NearbyStops,
  type StopEta,
} from "@/components/cards";
import { AssistantMessage, CardStep, RawToolStep, ReasoningMessage, WorkSummary } from "@/components/steps";
import { bilingual, CHAT_LABELS, I18nProvider, useI18n, type Lang } from "@/lib/i18n";
import { describeLocation, useUserLocation, type Coords, type LocationStatus } from "@/lib/location";
import { useModels } from "@/lib/models";
import { hasLayers, readMap } from "@/lib/map-state";
import { ModelPicker } from "@/components/ModelPicker";
import { MapPanel } from "@/components/MapPanel";

const AGENT_ID = "kmb_bus";

function BusChat({ coords, model }: { coords: Coords | null; model: string | null }) {
  const { lang, t } = useI18n();

  // Tell the agent which language to answer in and where the user is
  // (both read from AG-UI context on the server).
  useAgentContext({ description: "ui_language", value: t.agentLanguage });
  useAgentContext({ description: "user_location", value: describeLocation(coords) });
  // The model picked in the toolbar; the server falls back to its default if it isn't offered.
  useAgentContext({ description: "llm_model", value: model ?? "" });

  // `group: true` lets each step fold into the collapsed "Worked for …" bubble;
  // inside it every step is a one-line row that expands on click.
  useRenderTool(
    {
      name: "get_bus_eta",
      group: true,
      parameters: z.object({ route: z.string(), direction: z.string(), stop: z.string() }),
      render: ({ toolCallId, status, parameters, result }) => (
        <CardStep<BusEta>
          id={toolCallId}
          status={status}
          result={result}
          runningLabel={t.checkingArrivals(parameters?.route ?? "")}
          doneLabel={(d) => t.arrivalsAt(d.route, d.stops.map((s) => bilingual(lang, s.name_tc, s.name_en)[0]).join("、"))}
          card={(d) => <BusEtaCard data={d} />}
        />
      ),
    },
    [lang],
  );

  useRenderTool(
    {
      name: "get_stop_eta",
      group: true,
      parameters: z.object({ stop_id: z.string() }),
      render: ({ toolCallId, status, result }) => (
        <CardStep<StopEta>
          id={toolCallId}
          status={status}
          result={result}
          runningLabel={t.checkingStop}
          doneLabel={(d) => t.busesAt(bilingual(lang, d.name_tc, d.name_en)[0])}
          card={(d) => <StopEtaCard data={d} />}
        />
      ),
    },
    [lang],
  );

  useRenderTool(
    {
      name: "get_route_fare",
      group: true,
      parameters: z.object({ route: z.string() }),
      render: ({ toolCallId, status, parameters, result }) => (
        <CardStep<Fare>
          id={toolCallId}
          status={status}
          result={result}
          runningLabel={t.checkingFare(parameters?.route ?? "")}
          doneLabel={(d) => t.fareStep(d.route)}
          card={(d) => <FareCard data={d} />}
        />
      ),
    },
    [lang],
  );

  useRenderTool(
    {
      name: "find_nearby_stops",
      group: true,
      parameters: z.object({ latitude: z.number(), longitude: z.number() }),
      render: ({ toolCallId, status, result }) => (
        <CardStep<NearbyStops>
          id={toolCallId}
          status={status}
          result={result}
          runningLabel={t.checkingNearby}
          doneLabel={(d) => t.nearbyStops(d.stops.length)}
          card={(d) => <NearbyStopsCard data={d} />}
        />
      ),
    },
    [lang],
  );

  useRenderTool(
    {
      name: "*",
      group: true,
      render: ({ name, toolCallId, status, parameters, result }) => (
        <RawToolStep id={toolCallId} name={name} status={status} parameters={parameters} result={result} />
      ),
    },
    [lang],
  );

  useConfigureSuggestions({ suggestions: t.suggestions, available: "always" }, [lang]);

  return (
    <CopilotChat
      agentId={AGENT_ID}
      className="h-full"
      // "turn": steps (reasoning + tool calls) fold into one "Worked for Ns" bubble
      // that expands on click; each step inside is its own collapsed row.
      messageView={{
        toolCallDisplay: "turn",
        assistantMessage: AssistantMessage,
        reasoningMessage: ReasoningMessage,
        workSummary: WorkSummary,
      }}
      labels={{
        ...CHAT_LABELS[lang],
        chatInputPlaceholder: t.placeholder,
        welcomeMessageText: t.welcome,
        chatDisclaimerText: t.disclaimer,
      }}
    />
  );
}

function BusIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="size-6">
      <path d="M4 16c0 .88.39 1.67 1 2.22V20a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h8v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4S4 2.5 4 6v10Zm3.5 1a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm9 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM18 11H6V6h12v5Z" />
    </svg>
  );
}

function LanguageToggle() {
  const { lang, setLang } = useI18n();
  const options: { value: Lang; label: string }[] = [
    { value: "zh", label: "繁" },
    { value: "en", label: "EN" },
  ];
  return (
    <div role="group" aria-label="Language" className="flex rounded-full bg-white/15 p-0.5 text-sm font-semibold">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={lang === o.value}
          onClick={() => setLang(o.value)}
          className={`rounded-full px-3 py-1 transition-colors ${
            lang === o.value ? "bg-white text-kmb shadow-sm" : "text-white/85 hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LocationChip({ status, coords, onRetry }: { status: LocationStatus; coords: Coords | null; onRetry: () => void }) {
  const { t } = useI18n();
  const retryable = status === "denied";
  const title =
    status === "granted" && coords ? t.location.grantedHint(Math.round(coords.accuracy)) : retryable ? t.location.deniedHint : undefined;
  return (
    <button
      type="button"
      onClick={onRetry}
      disabled={!retryable}
      title={title}
      className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
        status === "granted" ? "bg-white/15 text-white" : "bg-white text-kmb enabled:hover:bg-white/90"
      }`}
    >
      <span className={status === "locating" ? "animate-pulse" : ""}>📍</span>
      <span className="hidden sm:inline">{t.location[status]}</span>
    </button>
  );
}

function NewChatButton({ onClear }: { onClear: () => void }) {
  const { t } = useI18n();
  const { agent } = useAgent({ agentId: AGENT_ID });
  return (
    <button
      type="button"
      title={t.newChat}
      onClick={() => {
        agent.abortRun();
        agent.setMessages([]);
        agent.setState({}); // clears the shared map too
        // The server keeps history per thread, so start a new one. AbstractAgent exposes
        // threadId as a setter; mutating it in an event handler is intended.
        // eslint-disable-next-line react-hooks/immutability
        agent.threadId = crypto.randomUUID();
        onClear();
      }}
      className="flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/25"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden className="size-4">
        <path d="M12 5v14M5 12h14" />
      </svg>
      <span className="hidden sm:inline">{t.newChat}</span>
    </button>
  );
}

function Header({ location, onClear }: { location: ReturnType<typeof useUserLocation>; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <header className="bg-kmb text-white shadow-md">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-kmb shadow-sm">
          <BusIcon />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-black tracking-wide">{t.appTitle}</h1>
            <span className="shrink-0 rounded-sm border border-white/50 px-1 text-[10px] font-semibold leading-4 text-white/90">
              {t.unofficial}
            </span>
          </div>
          <p className="truncate text-xs text-white/85">{t.appSubtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <LocationChip status={location.status} coords={location.coords} onRetry={location.request} />
          <NewChatButton onClear={onClear} />
          <LanguageToggle />
        </div>
      </div>
      {/* Livery stripe */}
      <div className="h-1.5 bg-white" />
      <div className="h-1 bg-kmb-dark" />
    </header>
  );
}

// Wide screens show the map beside the chat; narrow ones above it, on demand.
const WIDE = "(min-width: 1024px)";
const subscribeWide = (fn: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
};
const useIsWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);

function MapToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={open}
      className="flex shrink-0 items-center gap-1 rounded-full border border-zinc-200 px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
    >
      🗺️ {open ? t.map.hide : t.map.show}
    </button>
  );
}

function Workspace({ chatKey, location }: { chatKey: number; location: ReturnType<typeof useUserLocation> }) {
  const { models, selected, select } = useModels();
  const wide = useIsWide();
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  // On a phone the map opens by itself once the agent draws something, until the user
  // toggles it; then their choice sticks.
  const [mapPref, setMapPref] = useState<boolean | null>(null);
  const mapOpen = wide || (mapPref ?? hasLayers(readMap(agent.state)));
  const map = <MapPanel agentId={AGENT_ID} userCoords={location.coords} />;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1">
      <div className="flex min-h-0 w-full flex-col bg-white shadow-sm lg:max-w-xl dark:bg-zinc-900">
        <div className="flex items-center gap-2 border-b border-zinc-100 px-4 py-2 dark:border-zinc-800">
          <div className="min-w-0 flex-1">
            <ModelPicker models={models} selected={selected} onSelect={select} />
          </div>
          {!wide && <MapToggle open={mapOpen} onToggle={() => setMapPref(!mapOpen)} />}
        </div>
        {!wide && mapOpen && <div className="h-[40dvh] shrink-0 border-b border-zinc-200 dark:border-zinc-800">{map}</div>}
        <div className="min-h-0 flex-1">
          <BusChat key={chatKey} coords={location.coords} model={selected?.id ?? null} />
        </div>
      </div>
      {wide && <div className="min-h-0 flex-1 border-l border-zinc-200 dark:border-zinc-800">{map}</div>}
    </div>
  );
}

export default function BusAssistant() {
  const location = useUserLocation(); // asks for GPS permission when the app starts
  // Remounting the chat starts a fresh conversation (CopilotChat creates a new thread id).
  const [chatKey, setChatKey] = useState(0);
  return (
    <I18nProvider>
      <CopilotKitProvider runtimeUrl="/api/copilotkit" useSingleEndpoint>
        <main className="flex h-dvh flex-col bg-zinc-100 dark:bg-zinc-950">
          <Header location={location} onClear={() => setChatKey((k) => k + 1)} />
          <Workspace chatKey={chatKey} location={location} />
        </main>
      </CopilotKitProvider>
    </I18nProvider>
  );
}
