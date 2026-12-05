import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, clientIp } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
const schema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(190), subject: z.string().trim().min(1).max(160), message: z.string().trim().min(10).max(5000), website: z.string().max(0).optional() });
export async function POST(req: Request) {
  if (!rateLimit(`contact:${clientIp(req)}`, 5, 60 * 60_000)) return fail("Too many messages. Please try again later.", 429);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Please fill in every field (message: at least 10 characters).");
  const { website: _h, ...data } = p.data; // "website" is a honeypot
  try { await db.contactInquiry.create({ data }); return json({ ok: true }, 201); } catch (e) { console.error("contact failed", e); return fail("Could not save your message.", 500); }
}
