import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { ownsAsset } from "@/lib/ownership";
const schema = z.object({ name: z.string().trim().min(1).max(80), description: z.string().trim().max(500).optional(), imageUrl: z.string().url().max(1024).optional(), defaultVoiceId: z.string().min(1).optional(), consent: z.literal(true) });
export async function GET() {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const items = await db.character.findMany({ where: { OR: [{ userId }, { isPublic: true }] }, orderBy: { createdAt: "desc" } });
  return json(items);
}
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input. You must confirm you have rights to the image.");
  const { consent: _c, ...data } = p.data;
  if (!(await ownsAsset(userId, data.imageUrl))) return fail("Image must be one of your uploads.", 403);
  if (data.defaultVoiceId && !(await db.voice.findFirst({ where: { id: data.defaultVoiceId, userId, status: "READY" }, select: { id: true } }))) return fail("Voice must be one of your ready clones.", 403);
  return json(await db.character.create({ data: { ...data, userId, consentAt: new Date() } }), 201);
}
