"use client";

import { bilingual, useI18n } from "@/lib/i18n";

// --- Tool result shapes (see src/agui_demo/tools.py) ------------------------

export type Eta = { time: string | null; minutes: number | null; remark_en: string; remark_tc: string };
export type BusEta = {
  error?: string;
  route: string;
  destination_en: string;
  destination_tc: string;
  now: string;
  stops: { seq: number; name_en: string; name_tc: string; etas: Eta[] }[];
};
export type StopEta = {
  error?: string;
  name_en: string;
  name_tc: string;
  now: string;
  routes: { route: string; destination_en: string; destination_tc: string; etas: Eta[] }[];
};
export type Fare = {
  error?: string;
  route: string;
  variants: {
    company: string;
    from_en: string;
    from_tc: string;
    to_en: string;
    to_tc: string;
    full_fare: number | null;
    journey_minutes: number | null;
  }[];
};

export type NearbyStops = {
  error?: string;
  stops: { stop_id: string; name_en: string; name_tc: string; distance_m: number }[];
};

// --- Building blocks ---------------------------------------------------------

/** A KMB-style route plate: bold red number on white. */
export function RoutePlate({ route, size = "md" }: { route: string; size?: "sm" | "md" }) {
  const sizing = size === "sm" ? "min-w-10 px-1.5 text-sm" : "min-w-12 px-2 text-lg";
  return (
    <span className={`inline-flex items-center justify-center rounded-md bg-white font-black tracking-tight text-kmb shadow-sm ring-1 ring-black/5 ${sizing}`}>
      {route}
    </span>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="my-2 w-full max-w-md overflow-hidden rounded-2xl border border-zinc-200 bg-white text-sm shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      {children}
    </div>
  );
}

function CardHeader({ plate, title, subtitle }: { plate: React.ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="flex items-center gap-3 bg-kmb px-4 py-3 text-white">
      {plate}
      <div className="min-w-0">
        <div className="truncate font-bold">{title}</div>
        {subtitle && <div className="truncate text-xs text-white/85">{subtitle}</div>}
      </div>
    </div>
  );
}

export function EtaList({ etas }: { etas: Eta[] }) {
  const { lang, t } = useI18n();
  if (!etas.length) return <div className="text-zinc-500">{t.noBus}</div>;
  return (
    <ul className="flex flex-wrap gap-2">
      {etas.map((e, i) => {
        const remark = lang === "zh" ? e.remark_tc : e.remark_en;
        if (e.time === null) return <li key={i} className="text-zinc-500">{remark || t.noBus}</li>;
        const first = i === 0;
        return (
          <li
            key={i}
            title={remark}
            className={`flex items-baseline gap-1 rounded-lg px-2.5 py-1 ${
              first ? "bg-kmb text-white" : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            }`}
          >
            <span className="font-bold">{e.minutes === 0 ? t.arriving : t.minutes(e.minutes ?? 0)}</span>
            <span className={`text-xs ${first ? "text-white/80" : "text-zinc-500"}`}>{e.time}</span>
          </li>
        );
      })}
    </ul>
  );
}

// --- Cards -------------------------------------------------------------------

export function BusEtaCard({ data }: { data: BusEta }) {
  const { lang, t } = useI18n();
  const [dest] = bilingual(lang, data.destination_tc, data.destination_en);
  return (
    <Card>
      <CardHeader plate={<RoutePlate route={data.route} />} title={t.to(dest)} subtitle={t.updated(data.now)} />
      <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {data.stops.map((s) => {
          const [name, alt] = bilingual(lang, s.name_tc, s.name_en);
          return (
            <div key={s.seq} className="space-y-2 px-4 py-3">
              <div>
                <div className="font-semibold">{name}</div>
                <div className="text-xs text-zinc-500">{alt}</div>
              </div>
              <EtaList etas={s.etas} />
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function StopEtaCard({ data }: { data: StopEta }) {
  const { lang, t } = useI18n();
  const [name] = bilingual(lang, data.name_tc, data.name_en);
  return (
    <Card>
      <CardHeader plate={<span className="text-2xl">🚏</span>} title={name} subtitle={t.updated(data.now)} />
      <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {data.routes.map((r, i) => {
          const [dest] = bilingual(lang, r.destination_tc, r.destination_en);
          return (
            <div key={i} className="flex items-start gap-3 px-4 py-3">
              <RoutePlate route={r.route} size="sm" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="truncate text-xs text-zinc-500">{t.to(dest)}</div>
                <EtaList etas={r.etas} />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function FareCard({ data }: { data: Fare }) {
  const { lang, t } = useI18n();
  return (
    <Card>
      <CardHeader plate={<RoutePlate route={data.route} />} title={t.fareTitle} />
      <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {data.variants.map((v, i) => {
          const [from, fromAlt] = bilingual(lang, v.from_tc, v.from_en);
          const [to, toAlt] = bilingual(lang, v.to_tc, v.to_en);
          return (
            <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate font-semibold">
                  {from} → {to}
                </div>
                <div className="truncate text-xs text-zinc-500">
                  {fromAlt} → {toAlt} · {v.company}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-xl font-black text-kmb">${v.full_fare?.toFixed(1) ?? "?"}</div>
                {v.journey_minutes && <div className="text-xs text-zinc-500">{t.approxMinutes(v.journey_minutes)}</div>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="bg-kmb-soft px-4 py-2 text-xs text-kmb-dark dark:bg-zinc-800/60 dark:text-zinc-300">{t.fareNote}</div>
    </Card>
  );
}

export function NearbyStopsCard({ data }: { data: NearbyStops }) {
  const { lang, t } = useI18n();
  return (
    <Card>
      <CardHeader plate={<span className="text-2xl">📍</span>} title={t.nearbyTitle} />
      <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
        {data.stops.map((s) => {
          const [name, alt] = bilingual(lang, s.name_tc, s.name_en);
          return (
            <li key={s.stop_id} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <div className="min-w-0">
                <div className="truncate font-semibold">{name}</div>
                <div className="truncate text-xs text-zinc-500">{alt}</div>
              </div>
              <span className="shrink-0 rounded-full bg-kmb-soft px-2 py-0.5 text-xs font-bold text-kmb-dark">
                {t.meters(s.distance_m)}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
