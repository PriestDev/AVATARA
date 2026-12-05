import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { stopAnimationSession } from "@/services/animation";
import { stopAllUsageServices, stopUsageService } from "@/services/usage-billing";

const serviceUpdateSchema = z.object({
  service: z.enum(["animation", "voice"]),
  status: z.enum(["STOPPED", "FAILED"]),
  avgLatencyMs: z.number().int().min(0).max(60_000).optional(),
  liveVoice: z.string().max(120).optional(),
});

export async function GET(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  const session = await db.avatarSession.findFirst({
    where: { id: params.id, userId },
    select: {
      id: true,
      mode: true,
      startedAt: true,
      endedAt: true,
      animationStatus: true,
      voiceStatus: true,
      animationProvider: true,
      videoStartedAt: true,
      voiceSessions: { select: { startedAt: true, avgLatencyMs: true } },
    },
  });
  if (!session) return fail("Studio session not found.", 404);
  const audioStartedAt = session.voiceSessions[0]?.startedAt ?? null;
  const timingOffsetMs = audioStartedAt && session.videoStartedAt
    ? Math.abs(session.videoStartedAt.getTime() - audioStartedAt.getTime())
    : null;
  return json({ ...session, audioStartedAt, timingOffsetMs });
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  const parsed = serviceUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid service status update.");
  const session = await db.avatarSession.findFirst({
    where: { id: params.id, userId, endedAt: null },
    select: { id: true, animationStatus: true, voiceStatus: true, animationWorkerSessionId: true },
  });
  if (!session) return fail("Active studio session not found.", 404);

  if (parsed.data.service === "animation") {
    if (session.animationWorkerSessionId) {
      try {
        await stopAnimationSession(session.animationWorkerSessionId);
      } catch {
        await db.avatarSession.update({
          where: { id: session.id },
          data: { animationStatus: "FAILED", animationWorkerSessionId: null },
        });
        return fail("Could not stop the portrait animation worker.", 502);
      }
    }
    await db.avatarSession.update({
      where: { id: session.id },
      data: {
        animationStatus: parsed.data.status,
        animationWorkerSessionId: null,
        ...(parsed.data.status === "STOPPED" ? { videoStartedAt: null } : {}),
      },
    });
    await stopUsageService(
      session.id,
      "animation",
      parsed.data.status === "FAILED" ? "INTERRUPTED" : "COMPLETED",
    );
  } else {
    await db.$transaction([
      db.avatarSession.update({
        where: { id: session.id },
        data: { voiceStatus: parsed.data.status },
      }),
      db.voiceConversionSession.updateMany({
        where: { avatarSessionId: session.id, endedAt: null },
        data: {
          endedAt: new Date(),
          avgLatencyMs: parsed.data.avgLatencyMs,
          liveVoice: parsed.data.liveVoice,
        },
      }),
    ]);
    await stopUsageService(
      session.id,
      "voice",
      parsed.data.status === "FAILED" ? "INTERRUPTED" : "COMPLETED",
    );
  }

  const updated = await db.avatarSession.findUnique({
    where: { id: session.id },
    select: { animationStatus: true, voiceStatus: true, startedAt: true, endedAt: true },
  });
  let endedAt = updated?.endedAt ?? null;
  if (updated &&
      !["STARTING", "ACTIVE", "SIMULATED"].includes(updated.animationStatus) &&
      !["STARTING", "ACTIVE", "SIMULATED"].includes(updated.voiceStatus)) {
    const now = new Date();
    const ended = await db.avatarSession.update({
      where: { id: session.id },
      data: {
        endedAt: now,
        duration: Math.max(0, Math.floor((now.getTime() - updated.startedAt.getTime()) / 1000)),
      },
      select: { endedAt: true },
    });
    endedAt = ended.endedAt;
  }
  return json({ animationStatus: updated?.animationStatus, voiceStatus: updated?.voiceStatus, endedAt });
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  const parsed = z.object({
    avgLatencyMs: z.number().int().min(0).max(60_000).optional(),
    liveVoice: z.string().max(120).optional(),
  }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail("Invalid input.");
  const session = await db.avatarSession.findFirst({
    where: { id: params.id, userId, endedAt: null },
    select: { id: true, startedAt: true, animationWorkerSessionId: true },
  });
  if (!session) return fail("Active session not found.", 404);

  let animationStopFailed = false;
  if (session.animationWorkerSessionId) {
    try {
      await stopAnimationSession(session.animationWorkerSessionId);
    } catch {
      animationStopFailed = true;
    }
  }
  const now = new Date();
  const duration = Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000));
  await db.$transaction([
    db.avatarSession.update({
      where: { id: session.id },
      data: {
        endedAt: now,
        duration,
        animationStatus: animationStopFailed ? "FAILED" : "STOPPED",
        voiceStatus: "STOPPED",
        animationWorkerSessionId: null,
      },
    }),
    db.voiceConversionSession.updateMany({
      where: { avatarSessionId: session.id, endedAt: null },
      data: {
        endedAt: now,
        avgLatencyMs: parsed.data.avgLatencyMs,
        liveVoice: parsed.data.liveVoice,
      },
    }),
  ]);
  await stopAllUsageServices(
    userId,
    session.id,
    animationStopFailed ? "INTERRUPTED" : "COMPLETED",
  );
  if (animationStopFailed) return fail("Session ended, but the animation worker may still be running.", 502);
  return json({ duration });
}
