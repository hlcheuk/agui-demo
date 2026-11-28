// Server-side helpers for calling the Python agent service.

// The AG-UI endpoint of the Python agent server (uv run agui-server).
export const AGENT_URL = process.env.AGENT_URL ?? "http://localhost:8000/agent/kmb_bus";

// On Cloud Run the agent service is private (no unauthenticated access). Set
// AGENT_AUDIENCE to the agent service's URL and each call carries a Google ID token
// for this service's identity. Unset locally.
const AGENT_AUDIENCE = process.env.AGENT_AUDIENCE;
const METADATA_IDENTITY_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity";

let idToken: { value: string; expiresAt: number } | null = null;

export async function agentAuthHeaders(): Promise<Record<string, string>> {
  if (!AGENT_AUDIENCE) return {};
  // Tokens live for an hour; refresh a few minutes early.
  if (!idToken || idToken.expiresAt < Date.now()) {
    const res = await fetch(`${METADATA_IDENTITY_URL}?audience=${encodeURIComponent(AGENT_AUDIENCE)}`, {
      headers: { "Metadata-Flavor": "Google" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Could not get an ID token for the agent service: HTTP ${res.status}`);
    idToken = { value: await res.text(), expiresAt: Date.now() + 50 * 60_000 };
  }
  return { Authorization: `Bearer ${idToken.value}` };
}

/** Another path on the agent server, e.g. "/models". */
export function agentServerUrl(path: string): string {
  return new URL(path, AGENT_URL).toString();
}
