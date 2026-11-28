import { agentAuthHeaders, agentServerUrl } from "@/lib/agent-server";

/** The models users can pick, with prices — proxied from the (private) agent server. */
export async function GET() {
  try {
    const res = await fetch(agentServerUrl("/models"), { headers: await agentAuthHeaders(), cache: "no-store" });
    if (!res.ok) return Response.json({ error: `Agent server returned HTTP ${res.status}` }, { status: 502 });
    return Response.json(await res.json(), { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 502 });
  }
}
