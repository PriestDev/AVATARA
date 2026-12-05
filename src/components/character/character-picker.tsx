import { Avatar } from "@/components/avatar";
import { UploadZone } from "@/components/dashboard/upload-zone";
import { hueOf } from "@/lib/client-api";
import { cn } from "@/lib/utils";
import type { ApiCharacter } from "@/types";
export function CharacterPicker({ library, base, hasFile, onSelect, onFile }: { library: ApiCharacter[]; base?: ApiCharacter; hasFile: boolean; onSelect: (c: ApiCharacter) => void; onFile: (f?: File) => void }) {
  return (<div><h2 className="mb-2 text-sm font-medium">1. Character</h2>
    <div className="flex flex-wrap gap-2">{library.map((c) => { const on = base?.id === c.id; return (
      <button key={c.id} onClick={() => onSelect(c)} aria-pressed={on} className={cn("flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm", on ? "border-accent" : "border-neutral-800")}>
        <Avatar c={{ name: c.name, image: c.imageUrl ?? undefined, hue: hueOf(c.id) }} className="h-7 w-7 rounded-md text-xs" />{c.name}</button>); })}</div>
    <UploadZone accept="image/jpeg,image/png,image/webp" onFile={onFile} label={hasFile ? "Image selected — click to replace" : "Drop a character image (JPG, PNG, WebP, ≤ 5 MB)"} /></div>);
}
