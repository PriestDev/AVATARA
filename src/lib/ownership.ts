import { db } from "@/lib/db";
export const ownsAsset = async (userId: string, url?: string | null) => !url || !!(await db.uploadedAsset.findFirst({ where: { userId, fileUrl: url }, select: { id: true } }));
