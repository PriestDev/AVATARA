import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (message: string, status = 400) => json({ error: message }, status);
export async function requireUserId(): Promise<string | null> {
  const s = await auth(); return s?.user?.id ?? null;
}
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
