"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { formatPrice, type ModelInfo } from "@/lib/models";

function Price({ model }: { model: ModelInfo }) {
  const { t } = useI18n();
  return (
    <span className="tabular-nums">
      {t.model.input} {formatPrice(model.input)} · {t.model.output} {formatPrice(model.output)}
    </span>
  );
}

/** Dropdown to choose the LLM, showing each model's price per 1M tokens. */
export function ModelPicker({
  models,
  selected,
  onSelect,
}: {
  models: ModelInfo[];
  selected: ModelInfo | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!selected) return <div className="text-xs text-zinc-400">{t.model.loading}</div>;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex max-w-full items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs shadow-sm hover:border-kmb/50 dark:border-zinc-700 dark:bg-zinc-900"
      >
        <span className="font-semibold text-zinc-500">{t.model.label}</span>
        <span className="truncate font-mono font-semibold text-zinc-900 dark:text-zinc-100">{selected.id}</span>
        <span className="hidden text-zinc-500 sm:inline">
          · <Price model={selected} />
        </span>
        <span className={`text-zinc-400 transition-transform ${open ? "rotate-90" : ""}`}>›</span>
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-2 w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="flex items-center justify-between bg-kmb px-3 py-2 text-xs text-white">
            <span className="font-bold">{t.model.label}</span>
            <span className="text-white/85">{t.model.perMillion}</span>
          </div>
          <ul role="listbox" aria-label={t.model.label} className="max-h-80 overflow-y-auto py-1">
            {models.map((m) => {
              const active = m.id === selected.id;
              return (
                <li key={m.id} role="option" aria-selected={active}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(m.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800 ${
                      active ? "bg-kmb-soft dark:bg-red-950/40" : ""
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={`w-3 shrink-0 text-kmb ${active ? "" : "invisible"}`}>✓</span>
                      <span className="truncate font-mono font-semibold">{m.id}</span>
                      {m.offpeak_input !== null && (
                        <span
                          title={t.model.offpeakHint}
                          className="shrink-0 rounded bg-emerald-50 px-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                        >
                          {t.model.offpeak}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-zinc-500">
                      <Price model={m} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-zinc-100 px-3 py-2 text-[11px] leading-snug text-zinc-500 dark:border-zinc-800">
            {t.model.note}
          </div>
        </div>
      )}
    </div>
  );
}
