import type { Character } from "@/types";
export function Avatar({ c, className = "" }: { c: Pick<Character, "name" | "image" | "hue">; className?: string }) {
  return c.image
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={c.image} alt={c.name} className={`object-cover ${className}`} />
    : <div aria-label={c.name} className={`grid place-items-center font-semibold ${className}`} style={{ background: `radial-gradient(circle at 50% 40%, hsl(${c.hue} 55% 32%), #0a0a0a 75%)` }}>{c.name[0]}</div>;
}
