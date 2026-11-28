import {
  CopilotRuntime,
  InMemoryAgentRunner,
  createCopilotEndpointSingleRoute,
} from "@copilotkit/runtime/v2";
import { LangGraphHttpAgent } from "@ag-ui/langgraph";
import { handle } from "hono/vercel";
import { AGENT_URL, agentAuthHeaders } from "@/lib/agent-server";

const agent = new LangGraphHttpAgent({ url: AGENT_URL });

const runtime = new CopilotRuntime({
  agents: { kmb_bus: agent },
  runner: new InMemoryAgentRunner(),
});

const handler = handle(
  createCopilotEndpointSingleRoute({ runtime, basePath: "/api/copilotkit" }),
);

export async function POST(request: Request) {
  // The runtime clones this agent per run, copying its headers.
  agent.headers = { ...agent.headers, ...(await agentAuthHeaders()) };
  const response = await handler(request);
  // Make sure browsers decode Chinese stop names in the SSE stream as UTF-8.
  if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
    const headers = new Headers(response.headers);
    headers.set("content-type", "text/event-stream; charset=utf-8");
    return new Response(response.body, { status: response.status, headers });
  }
  return response;
}

export const GET = handler;
