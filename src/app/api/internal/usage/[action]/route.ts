import { timingSafeEqual } from "crypto";
import { z } from "zod";
import { fail, json } from "@/lib/api";
import {
  heartbeatUsageService,
  startUsageService,
  stopUsageService,
} from "@/services/usage-billing";

const startSchema = z.object({
  sessionId: z.string().min(1).max(191),
  service: z.enum(["voice", "animation"]),
});
const stopSchema = startSchema.extend({
  reason: z.enum(["COMPLETED", "INTERRUPTED"]).default("COMPLETED"),
});

function isAuthorized(request: Request) {
  const expected = process.env.AI_ENGINE_INTERNAL_TOKEN;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || expected.length < 32 || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function POST(
  request: Request,
  { params }: { params: { action: string } },
) {
  if (!isAuthorized(request)) return fail("Unauthorized", 401);
  const body = await request.json().catch(() => null);

  if (params.action === "start") {
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) return fail("Invalid usage start request.");
    try {
      const result = await startUsageService(parsed.data.sessionId, parsed.data.service);
      if (!result.active) {
        const reason = "reason" in result && typeof result.reason === "string"
          ? result.reason
          : "Usage session could not be started.";
        const status = reason.includes("time remains") ? 402 : 409;
        return fail(reason, status);
      }
      return json(result);
    } catch (error) {
      console.error("Usage session start failed", error);
      return fail("Could not start usage tracking.", 500);
    }
  }

  if (params.action === "heartbeat") {
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) return fail("Invalid usage heartbeat.");
    try {
      const result = await heartbeatUsageService(parsed.data.sessionId, parsed.data.service);
      if (!result.active) return fail("Usage session is no longer active.", 409);
      return json(result);
    } catch (error) {
      console.error("Usage heartbeat failed", error);
      return fail("Could not record usage heartbeat.", 500);
    }
  }

  if (params.action === "stop") {
    const parsed = stopSchema.safeParse(body);
    if (!parsed.success) return fail("Invalid usage stop request.");
    try {
      return json(await stopUsageService(
        parsed.data.sessionId,
        parsed.data.service,
        parsed.data.reason,
      ));
    } catch (error) {
      console.error("Usage session stop failed", error);
      return fail("Could not stop usage tracking.", 500);
    }
  }

  return fail("Unknown usage action.", 404);
}
