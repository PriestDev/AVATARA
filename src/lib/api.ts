import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (message: string, status = 400) => json({ error: message }, status);
export async function requireUserId(): Promise<string | null> {
  const id = (await auth())?.user?.id;
  if (!id) return null;
  const user = await db.user.findUnique({ where: { id }, select: { emailVerified: true } });
  return user?.emailVerified ? id : null;
}
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
