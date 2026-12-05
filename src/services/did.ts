// D-ID Echo session (https://docs.d-id.com/docs/echo-sessions-quickstart). Server-side only.
export class DidError extends Error { constructor(public code: "DID_NOT_CONFIGURED" | "DID_REQUEST_FAILED", public status: number) { super(code); } }
export interface EchoSession { id: string; session_url: string; session_token: string; echo_token: string }
export async function createEchoSession(): Promise<EchoSession> {
  const key = process.env.DID_API_KEY, agent = process.env.DID_AGENT_ID;
  if (!key || !agent) throw new DidError("DID_NOT_CONFIGURED", 503);
  const r = await fetch(`https://api.d-id.com/v2/agents/${agent}/sessions`, {
    method: "POST", cache: "no-store",
    headers: { Authorization: `Basic ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ session_type: "echo" }),
  }).catch(() => null);
  if (!r?.ok) throw new DidError("DID_REQUEST_FAILED", 502);
  return (await r.json()) as EchoSession;
}
