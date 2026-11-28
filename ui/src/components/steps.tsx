"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  CopilotChatAssistantMessage,
  CopilotChatReasoningMessage,
  CopilotChatWorkSummary,
} from "@copilotkit/react-core/v2";
import { useI18n } from "@/lib/i18n";

export function parse<T>(result: unknown): T | null {
  if (typeof result !== "string") return (result as T) ?? null;
  try {
    return JSON.parse(result) as T;
  } catch {
    return null;
  }
}

// --- Step rows -----------------------------------------------------------------

type StepStatus = "running" | "done" | "error";
type StepKind = "reasoning" | "tool" | "message";

const KIND_STYLES: Record<StepKind, string> = {
  reasoning: "bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  tool: "bg-kmb-soft text-kmb-dark dark:bg-red-950 dark:text-red-300",
  message: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
};

/** Tells users what kind of intermediate step a row is. */
export function KindBadge({ kind }: { kind: StepKind }) {
  const { t } = useI18n();
  return (
    <span className={`rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${KIND_STYLES[kind]}`}>
      {t.kinds[kind]}
    </span>
  );
}

// Which steps are expanded, keyed by tool call / message id. Kept outside React state
// because CopilotKit remounts the step rows as the chat re-renders.
const openSteps = new Set<string>();
const stepListeners = new Set<() => void>();
const subscribeSteps = (fn: () => void) => {
  stepListeners.add(fn);
  return () => stepListeners.delete(fn);
};
function toggleStep(id: string) {
  if (!openSteps.delete(id)) openSteps.add(id);
  stepListeners.forEach((fn) => fn());
}

/** One intermediate step: a one-line header that expands to its details on click. */
export function Step({
  id,
  kind,
  status,
  label,
  children,
}: {
  id: string;
  kind: StepKind;
  status: StepStatus;
  label: string;
  children?: React.ReactNode;
}) {
  const open = useSyncExternalStore(subscribeSteps, () => openSteps.has(id), () => false);
  const icon = status === "running" ? "⋯" : status === "error" ? "⚠️" : "✓";
  const expandable = !!children;
  return (
    <div className="my-1 text-sm">
      <button
        type="button"
        disabled={!expandable}
        onClick={() => toggleStep(id)}
        className="flex items-center gap-1.5 text-zinc-500 enabled:hover:text-zinc-900 dark:enabled:hover:text-zinc-100"
      >
        <span className={`w-4 text-center ${status === "running" ? "animate-pulse text-kmb" : ""}`}>{icon}</span>
        <KindBadge kind={kind} />
        <span>{label}</span>
        {expandable && <span className={`text-xs transition-transform ${open ? "rotate-90" : ""}`}>›</span>}
      </button>
      {open && children && <div className="mt-1 pl-6">{children}</div>}
    </div>
  );
}

/** Render a card-producing tool call as a collapsed step. */
export function CardStep<T extends { error?: string }>(props: {
  id: string;
  status: string;
  result: unknown;
  runningLabel: string;
  doneLabel: (data: T) => string;
  card: (data: T) => React.ReactNode;
}) {
  const { t } = useI18n();
  if (props.status !== "complete") return <Step id={props.id} kind="tool" status="running" label={`${props.runningLabel}…`} />;
  const data = parse<T>(props.result);
  if (!data || data.error) {
    const message = data?.error ?? String(props.result ?? t.noData).slice(0, 200);
    return (
      <Step id={props.id} kind="tool" status="error" label={props.runningLabel}>
        <div className="text-xs text-zinc-500">{message}</div>
      </Step>
    );
  }
  return (
    <Step id={props.id} kind="tool" status="done" label={props.doneLabel(data)}>
      {props.card(data)}
    </Step>
  );
}

/** Lookup tools without a card: expand to the raw call and result. */
export function RawToolStep(props: { id: string; name: string; status: string; parameters: unknown; result: unknown }) {
  const { t } = useI18n();
  return (
    <Step id={props.id} kind="tool" status={props.status === "complete" ? "done" : "running"} label={t.tools[props.name] ?? props.name}>
      <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 text-xs text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300">
        {`${props.name}(${JSON.stringify(props.parameters ?? {})})`}
        {props.result ? `\n\n${String(props.result)}` : ""}
      </pre>
    </Step>
  );
}

// --- Chat slot overrides -----------------------------------------------------

type AssistantMessageProps = React.ComponentProps<typeof CopilotChatAssistantMessage>;
type MarkdownProps = React.ComponentProps<typeof CopilotChatAssistantMessage.MarkdownRenderer>;

function NarrationMarkdown(props: MarkdownProps) {
  if (!props.content?.trim()) return null; // tool-call-only steps have no text to label
  return (
    <div>
      <KindBadge kind="message" />
      <CopilotChatAssistantMessage.MarkdownRenderer {...props} />
    </div>
  );
}

/** Show copy/feedback toolbar only on the final answer, not on folded intermediate steps. */
export const AssistantMessage = Object.assign(function AssistantMessage(props: AssistantMessageProps) {
  const { message } = props;
  const isFinalAnswer = !message.toolCalls?.length && !!message.content;
  return (
    <CopilotChatAssistantMessage
      {...props}
      toolbarVisible={isFinalAnswer && props.toolbarVisible !== false}
      // Text the agent writes between steps folds with them; label it as a "Message" step.
      markdownRenderer={isFinalAnswer ? props.markdownRenderer : NarrationMarkdown}
    />
  );
}, CopilotChatAssistantMessage); // keep the slot's static sub-components

type ReasoningMessageProps = React.ComponentProps<typeof CopilotChatReasoningMessage>;

/** The model's thinking as a collapsed step (CopilotKit's default opens while streaming). */
export const ReasoningMessage = Object.assign(function ReasoningMessage({ message, isRunning, isLatest }: ReasoningMessageProps) {
  const { t } = useI18n();
  const streaming = !!isRunning && isLatest !== false;
  const text = typeof message.content === "string" ? message.content : "";
  return (
    <Step id={message.id} kind="reasoning" status={streaming ? "running" : "done"} label={streaming ? t.thinking : t.thoughtProcess}>
      {text && <div className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-500">{text}</div>}
    </Step>
  );
}, CopilotChatReasoningMessage); // keep the slot's static sub-components

type WorkSummaryProps = React.ComponentProps<typeof CopilotChatWorkSummary>;

/** Localized "Working… / Worked for 9s · 5 tools" toggle for the folded steps. */
export function WorkSummary({ isWorking, isOpen, calls, elapsedMs, workingSince, className, ...buttonProps }: WorkSummaryProps) {
  const { t } = useI18n();
  const [now, setNow] = useState(0); // ticks from an interval: Date.now() during render breaks SSR
  useEffect(() => {
    if (!isWorking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isWorking]);

  const liveSeconds = workingSince && now ? Math.max(0, Math.round((now - workingSince) / 1000)) : 0;
  const failed = calls.filter((c) => c.toolMessage?.error).length;
  const title = isWorking
    ? `${t.working} ${t.seconds(liveSeconds)}`
    : elapsedMs !== undefined
      ? t.workedFor(t.seconds(Math.max(1, Math.round(elapsedMs / 1000))))
      : t.toolsUsed(calls.length);

  return (
    <button
      type="button"
      {...buttonProps}
      className={`my-1 inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs text-zinc-600 shadow-sm hover:border-kmb/40 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 ${className ?? ""}`}
    >
      <span className={`size-2 rounded-full ${isWorking ? "animate-pulse bg-kmb" : "bg-emerald-500"}`} />
      <span className="font-semibold">{title}</span>
      {calls.length > 0 && <span className="text-zinc-400">· {t.toolsUsed(calls.length)}</span>}
      {failed > 0 && <span className="text-kmb">· {t.failed(failed)}</span>}
      <span className={`text-zinc-400 transition-transform ${isOpen ? "rotate-90" : ""}`}>›</span>
    </button>
  );
}
