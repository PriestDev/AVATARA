import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const characters = [["seed-aria", "Aria", "Calm guide"], ["seed-leo", "Leo", "Friendly coach"], ["seed-mira", "Mira", "Curious storyteller"]];
const voices = [["seed-warm", "Warm"], ["seed-bright", "Bright"], ["seed-deep", "Deep"]];
async function main() {
  for (const [id, name, description] of characters)
    await db.character.upsert({ where: { id }, update: {}, create: { id, name, description, isPublic: true } });
  // Library voices are placeholders: no providerVoiceId until a voice provider is configured.
  for (const [id, name] of voices)
    await db.voice.upsert({ where: { id }, update: {}, create: { id, name, status: "PENDING" } });
}
main().finally(() => db.$disconnect());
