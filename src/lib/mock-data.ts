import type { Character, VoiceProfile } from "@/types";
export const BRAND = "Avatara"; // change branding here
export const LIBRARY: Character[] = [
  { id: "c1", name: "Aria", tagline: "Calm guide", hue: 250 },
  { id: "c2", name: "Leo", tagline: "Friendly coach", hue: 160 },
  { id: "c3", name: "Mira", tagline: "Curious storyteller", hue: 330 },
  { id: "c4", name: "Kai", tagline: "Sharp analyst", hue: 30 },
];
export const VOICES: VoiceProfile[] = [
  { id: "v1", name: "Warm", description: "Soft, steady", source: "library" },
  { id: "v2", name: "Bright", description: "Energetic, clear", source: "library" },
  { id: "v3", name: "Deep", description: "Low, measured", source: "library" },
];
export const USAGE = [{ label: "Minutes used", value: "42 / 120" }, { label: "Characters", value: "3" }, { label: "Sessions", value: "11" }];
export const PLANS = [
  { name: "Starter", price: "$0", items: ["30 min / month", "Library characters"] },
  { name: "Pro", price: "$24", items: ["300 min / month", "Custom characters", "Voice uploads"], featured: true },
  { name: "Team", price: "$79", items: ["1,500 min / month", "Shared workspace", "Priority support"] },
];
