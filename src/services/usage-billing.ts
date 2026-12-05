import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export type ProcessingService = "voice" | "animation";
export type UsageEndReason = "COMPLETED" | "INTERRUPTED";
type StudioBillingMode = "IMAGE_ANIMATION" | "VOICE_CHANGER" | "COMBINED";

export const USAGE_HEARTBEAT_LEASE_MS = 15_000;

const MODE_SECOND_RATES: Record<StudioBillingMode, number> = {
  IMAGE_ANIMATION: 1,
  VOICE_CHANGER: 1,
  COMBINED: 1,
};

type WalletBalance = {
  trialSecondsRemaining: number;
  purchasedSeconds: number;
  activeSessionId: string | null;
};

type BillingRecord = {
  id: string;
  avatarSessionId: string;
  userId: string;
  mode: StudioBillingMode;
  status: "ACTIVE" | "COMPLETED" | "INTERRUPTED" | "INSUFFICIENT_FUNDS";
  voiceProcessing: boolean;
  animationProcessing: boolean;
  heartbeatAt: Date;
  remainderMs: number;
  billedSeconds: number;
};

export function calculateUsageDebit(
  trialAvailable: number,
  purchasedAvailable: number,
  requestedSeconds: number,
) {
  const requested = Math.max(0, Math.floor(requestedSeconds));
  const trialSeconds = Math.min(Math.max(0, trialAvailable), requested);
  const purchasedSeconds = Math.min(
    Math.max(0, purchasedAvailable),
    requested - trialSeconds,
  );
  return {
    trialSeconds,
    purchasedSeconds,
    chargedSeconds: trialSeconds + purchasedSeconds,
    trialRemaining: Math.max(0, trialAvailable - trialSeconds),
    purchasedRemaining: Math.max(0, purchasedAvailable - purchasedSeconds),
  };
}

async function ensureWallet(userId: string) {
  return db.usageWallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

async function lockWallet(tx: Prisma.TransactionClient, userId: string) {
  const rows = await tx.$queryRaw<WalletBalance[]>(Prisma.sql`
    SELECT trialSecondsRemaining, purchasedSeconds, activeSessionId
    FROM UsageWallet
    WHERE userId = ${userId}
    FOR UPDATE
  `);
  return rows[0] ?? null;
}

async function loadBillingRecord(tx: Prisma.TransactionClient, sessionId: string) {
  return tx.usageBillingSession.findUnique({
    where: { avatarSessionId: sessionId },
  });
}

async function applyElapsedUsage(
  tx: Prisma.TransactionClient,
  wallet: WalletBalance,
  record: BillingRecord,
  at: Date,
  options: {
    endReason?: UsageEndReason;
    voiceProcessing?: boolean;
    animationProcessing?: boolean;
  } = {},
) {
  const elapsedMs = Math.max(
    0,
    Math.min(
      at.getTime() - record.heartbeatAt.getTime(),
      USAGE_HEARTBEAT_LEASE_MS,
    ),
  );
  // Preserve fractional mode-weighted seconds across heartbeats.
  const weightedElapsedMs = elapsedMs * MODE_SECOND_RATES[record.mode] + record.remainderMs;
  const requestedSeconds = Math.floor(weightedElapsedMs / 1000);
  const debit = calculateUsageDebit(
    wallet.trialSecondsRemaining,
    wallet.purchasedSeconds,
    requestedSeconds,
  );
  const noBalanceRemains = debit.trialRemaining + debit.purchasedRemaining === 0;
  const insufficient = debit.chargedSeconds < requestedSeconds || noBalanceRemains;
  const status = insufficient
    ? "INSUFFICIENT_FUNDS"
    : options.endReason ?? "ACTIVE";
  const active = status === "ACTIVE";

  await tx.usageWallet.update({
    where: { userId: record.userId },
    data: {
      trialSecondsRemaining: debit.trialRemaining,
      purchasedSeconds: debit.purchasedRemaining,
      activeSessionId: active ? record.avatarSessionId : null,
    },
  });

  const ledgerEntries = [];
  if (debit.trialSeconds > 0) {
    ledgerEntries.push({
      userId: record.userId,
      billingSessionId: record.id,
      kind: "USAGE" as const,
      bucket: "TRIAL" as const,
      seconds: -debit.trialSeconds,
      balanceAfter: debit.trialRemaining,
    });
  }
  if (debit.purchasedSeconds > 0) {
    ledgerEntries.push({
      userId: record.userId,
      billingSessionId: record.id,
      kind: "USAGE" as const,
      bucket: "PURCHASED" as const,
      seconds: -debit.purchasedSeconds,
      balanceAfter: debit.purchasedRemaining,
    });
  }
  if (ledgerEntries.length) {
    await tx.usageLedgerEntry.createMany({ data: ledgerEntries });
  }

  const updated = await tx.usageBillingSession.update({
    where: { id: record.id },
    data: {
      status,
      heartbeatAt: at,
      endedAt: active ? null : at,
      billedSeconds: { increment: debit.chargedSeconds },
      remainderMs: active ? weightedElapsedMs % 1000 : 0,
      voiceProcessing: active
        ? options.voiceProcessing ?? record.voiceProcessing
        : false,
      animationProcessing: active
        ? options.animationProcessing ?? record.animationProcessing
        : false,
    },
  });

  return {
    active: updated.status === "ACTIVE",
    status: updated.status,
    billedSeconds: updated.billedSeconds,
    chargedSeconds: debit.chargedSeconds,
  };
}

export async function startUsageService(
  avatarSessionId: string,
  service: ProcessingService,
) {
  const initialSession = await db.avatarSession.findFirst({
    where: { id: avatarSessionId, endedAt: null },
    select: { userId: true },
  });
  if (!initialSession) return { active: false, reason: "Studio session is not active." };
  await reconcileStaleUsageSessions(initialSession.userId);
  await ensureWallet(initialSession.userId);

  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, initialSession.userId);
    if (!wallet) return { active: false, reason: "Usage wallet is unavailable." };

    const session = await tx.avatarSession.findFirst({
      where: { id: avatarSessionId, userId: initialSession.userId, endedAt: null },
      select: {
        id: true,
        mode: true,
        voiceStatus: true,
        animationStatus: true,
      },
    });
    const serviceIsActive = service === "voice"
      ? session?.mode !== "IMAGE_ANIMATION" && session?.voiceStatus === "ACTIVE"
      : session?.mode !== "VOICE_CHANGER" && session?.animationStatus === "ACTIVE";
    if (!session || !serviceIsActive) {
      return { active: false, reason: "AI processing has not started for this service." };
    }

    const record = await loadBillingRecord(tx, avatarSessionId);
    if (wallet.activeSessionId && wallet.activeSessionId !== avatarSessionId) {
      return { active: false, reason: "Another processing session is already using this wallet." };
    }
    if (
      record &&
      ["COMPLETED", "INSUFFICIENT_FUNDS"].includes(record.status)
    ) {
      return { active: false, reason: "This usage session cannot be resumed." };
    }
    if (wallet.trialSecondsRemaining + wallet.purchasedSeconds <= 0) {
      return { active: false, reason: "No processing time remains in this wallet." };
    }

    const now = new Date();
    const voiceProcessing = service === "voice" || Boolean(record?.voiceProcessing);
    const animationProcessing = service === "animation" || Boolean(record?.animationProcessing);
    await tx.usageWallet.update({
      where: { userId: initialSession.userId },
      data: { activeSessionId: avatarSessionId },
    });
    const billing = record?.status === "ACTIVE"
      ? await tx.usageBillingSession.update({
        where: { id: record.id },
        data: { voiceProcessing, animationProcessing },
      })
      : record
      ? await tx.usageBillingSession.update({
        where: { id: record.id },
        data: {
          status: "ACTIVE",
          heartbeatAt: now,
          endedAt: null,
          voiceProcessing,
          animationProcessing,
        },
      })
      : await tx.usageBillingSession.create({
        data: {
          avatarSessionId,
          userId: initialSession.userId,
          mode: session.mode,
          status: "ACTIVE",
          heartbeatAt: now,
          voiceProcessing,
          animationProcessing,
        },
      });

    return { active: true, startedAt: billing.startedAt };
  });
}

export async function heartbeatUsageService(
  avatarSessionId: string,
  service: ProcessingService,
) {
  const initialRecord = await db.usageBillingSession.findUnique({
    where: { avatarSessionId },
    select: { userId: true },
  });
  if (!initialRecord) return { active: false, reason: "Usage session was not started." };

  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, initialRecord.userId);
    const record = await loadBillingRecord(tx, avatarSessionId);
    if (!wallet || !record || record.status !== "ACTIVE") {
      return { active: false, reason: "Usage session is not active." };
    }
    const serviceActive = service === "voice"
      ? record.voiceProcessing
      : record.animationProcessing;
    if (!serviceActive || wallet.activeSessionId !== avatarSessionId) {
      return { active: false, reason: "This processing service is no longer active." };
    }

    const now = new Date();
    if (now.getTime() - record.heartbeatAt.getTime() > USAGE_HEARTBEAT_LEASE_MS) {
      const cutoff = new Date(record.heartbeatAt.getTime() + USAGE_HEARTBEAT_LEASE_MS);
      return applyElapsedUsage(tx, wallet, record, cutoff, {
        endReason: "INTERRUPTED",
        voiceProcessing: false,
        animationProcessing: false,
      });
    }
    return applyElapsedUsage(tx, wallet, record, now);
  });
}

export async function stopUsageService(
  avatarSessionId: string,
  service: ProcessingService,
  reason: UsageEndReason = "COMPLETED",
) {
  const initialRecord = await db.usageBillingSession.findUnique({
    where: { avatarSessionId },
    select: { userId: true },
  });
  if (!initialRecord) return { active: false, billedSeconds: 0 };

  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, initialRecord.userId);
    const record = await loadBillingRecord(tx, avatarSessionId);
    if (!wallet || !record || record.status !== "ACTIVE") {
      return { active: false, billedSeconds: record?.billedSeconds ?? 0 };
    }

    const voiceProcessing = service === "voice" ? false : record.voiceProcessing;
    const animationProcessing = service === "animation" ? false : record.animationProcessing;
    const endReason = voiceProcessing || animationProcessing ? undefined : reason;
    return applyElapsedUsage(tx, wallet, record, new Date(), {
      endReason,
      voiceProcessing,
      animationProcessing,
    });
  });
}

export async function stopAllUsageServices(
  userId: string,
  avatarSessionId: string,
  reason: UsageEndReason = "COMPLETED",
) {
  const existing = await db.usageBillingSession.findUnique({
    where: { avatarSessionId },
    select: { id: true, userId: true, status: true },
  });
  if (!existing || existing.userId !== userId || existing.status !== "ACTIVE") {
    return { active: false, billedSeconds: 0 };
  }

  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, userId);
    const record = await loadBillingRecord(tx, avatarSessionId);
    if (!wallet || !record || record.status !== "ACTIVE") {
      return { active: false, billedSeconds: record?.billedSeconds ?? 0 };
    }
    return applyElapsedUsage(tx, wallet, record, new Date(), {
      endReason: reason,
      voiceProcessing: false,
      animationProcessing: false,
    });
  });
}

async function interruptStaleUsageSession(avatarSessionId: string, userId: string) {
  return db.$transaction(async (tx) => {
    const wallet = await lockWallet(tx, userId);
    const record = await loadBillingRecord(tx, avatarSessionId);
    if (!wallet || !record || record.status !== "ACTIVE") return;
    const cutoff = new Date(record.heartbeatAt.getTime() + USAGE_HEARTBEAT_LEASE_MS);
    if (Date.now() - cutoff.getTime() < 0) return;
    await applyElapsedUsage(tx, wallet, record, cutoff, {
      endReason: "INTERRUPTED",
      voiceProcessing: false,
      animationProcessing: false,
    });
  });
}

export async function reconcileStaleUsageSessions(userId: string) {
  const staleBefore = new Date(Date.now() - USAGE_HEARTBEAT_LEASE_MS);
  const stale = await db.usageBillingSession.findMany({
    where: { userId, status: "ACTIVE", heartbeatAt: { lt: staleBefore } },
    select: { avatarSessionId: true },
  });
  for (const session of stale) {
    await interruptStaleUsageSession(session.avatarSessionId, userId);
  }
}

export async function getUsageSummary(userId: string) {
  await ensureWallet(userId);
  await reconcileStaleUsageSessions(userId);
  let wallet = await db.usageWallet.findUnique({ where: { userId } });
  if (!wallet) throw new Error("Usage wallet was not created.");

  const active = await db.usageBillingSession.findFirst({
    where: { userId, status: "ACTIVE" },
    select: {
      avatarSessionId: true,
      mode: true,
      startedAt: true,
      billedSeconds: true,
    },
  });
  if (wallet.activeSessionId && !active) {
    await db.usageWallet.updateMany({
      where: { userId, activeSessionId: wallet.activeSessionId },
      data: { activeSessionId: null },
    });
    wallet = await db.usageWallet.findUniqueOrThrow({ where: { userId } });
  }

  const history = await db.usageBillingSession.findMany({
    where: { userId, status: { not: "ACTIVE" } },
    orderBy: { startedAt: "desc" },
    take: 10,
    select: { mode: true, status: true, startedAt: true, endedAt: true, billedSeconds: true },
  });
  return {
    trialSecondsRemaining: wallet.trialSecondsRemaining,
    purchasedSeconds: wallet.purchasedSeconds,
    activeSession: active
      ? {
        ...active,
        elapsedSeconds: Math.max(0, Math.floor((Date.now() - active.startedAt.getTime()) / 1000)),
      }
      : null,
    history,
  };
}
