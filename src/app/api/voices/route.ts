import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { ownsAsset } from "@/lib/ownership";
const schema = z.object({ name: z.string().trim().min(1).max(80), sampleUrl: z.string().url().max(1024).optional(), consent: z.literal(true) });
export async function GET() {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  return json(await db.voice.findMany({ where: { OR: [{ userId }, { userId: null }] }, orderBy: { createdAt: "desc" } }));
}
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const p = schema.safeParse(await req.json().catch(() => null)); if (!p.success) return fail("Invalid input. You must confirm you have rights to this voice.");
  if (!(await ownsAsset(userId, p.data.sampleUrl))) return fail("Sample must be one of your uploads.", 403);
  // Stays PENDING: no voice provider can create a provider voice yet.
  return json(await db.voice.create({ data: { name: p.data.name, sampleUrl: p.data.sampleUrl, userId, status: "PENDING", consentAt: new Date() } }), 201);
}
