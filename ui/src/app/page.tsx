import { Suspense } from "react";
import BusAssistant from "@/components/BusAssistant";

// The chat reads the clock while rendering (CopilotKit), so it can't be prerendered
// at build time; the Suspense boundary renders it per visit instead.
export default function Page() {
  return (
    <Suspense fallback={<div className="h-dvh bg-zinc-100 dark:bg-zinc-950" />}>
      <BusAssistant />
    </Suspense>
  );
}
