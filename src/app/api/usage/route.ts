import { fail, json, requireUserId } from "@/lib/api";
import { getUsageSummary } from "@/services/usage-billing";

export async function GET() {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  try {
    return json(await getUsageSummary(userId));
  } catch (error) {
    console.error("Usage summary request failed", error);
    return fail("Could not load usage information.", 500);
  }
}
