export const TOP_UP_PACKS = [
  { id: "8-minutes", label: "8 minutes", usdCents: 599, seconds: 8 * 60 },
  { id: "12-minutes", label: "12 minutes", usdCents: 999, seconds: 12 * 60 },
  { id: "28-minutes", label: "28 minutes", usdCents: 2999, seconds: 28 * 60 },
  { id: "60-minutes", label: "60 minutes", usdCents: 4999, seconds: 60 * 60 },
] as const;

export type TopUpPackId = (typeof TOP_UP_PACKS)[number]["id"];

export function getTopUpPack(packId: string) {
  return TOP_UP_PACKS.find((pack) => pack.id === packId);
}
