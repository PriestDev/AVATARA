// Resemble Live VC: server-side ticket exchange only. The API key never reaches the browser.
export async function testResemble(): Promise<"ok" | "requires_access" | "failing"> {
  const r = await fetch(`${process.env.RESEMBLE_BASE_URL!.replace(/\/$/, "")}/api/auth/ticket`, { method: "POST", headers: { "X-Api-Key": process.env.RESEMBLE_API_KEY! }, cache: "no-store" }).catch(() => null);
  return !r ? "failing" : r.status === 403 ? "requires_access" : r.ok ? "ok" : "failing";
}
