"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/** A model users can pick; prices are US$ per 1M tokens (see src/agui_demo/models.py). */
export type ModelInfo = {
  id: string;
  input: number;
  cached_input: number;
  output: number;
  offpeak_input: number | null;
  offpeak_output: number | null;
};

type Catalog = { default: string; models: ModelInfo[] };

// The user's pick lives in localStorage (per browser), like the language.
const STORAGE_KEY = "kmb-assistant-model";
const listeners = new Set<() => void>();
let memoryPick: string | null = null; // fallback when storage is unavailable

function readPick(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? memoryPick;
  } catch {
    return memoryPick;
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setPick(id: string) {
  memoryPick = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {}
  listeners.forEach((fn) => fn());
}

/** The model catalog from the server and the user's current choice. */
export function useModels() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const pick = useSyncExternalStore(subscribe, readPick, () => null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/models")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Catalog | null) => {
        if (!cancelled && data?.models?.length) setCatalog(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const models = catalog?.models ?? [];
  // A saved pick that's no longer offered falls back to the server's default.
  const selected = models.find((m) => m.id === pick) ?? models.find((m) => m.id === catalog?.default) ?? null;
  return { models, selected, select: setPick };
}

/** Exact listed price with at least 2 decimals: $0.15, $0.125, $0.0028, $15.00. */
export function formatPrice(usd: number): string {
  const trimmed = usd.toFixed(4).replace(/0+$/, "");
  return `$${trimmed.split(".")[1].length < 2 ? usd.toFixed(2) : trimmed}`;
}
