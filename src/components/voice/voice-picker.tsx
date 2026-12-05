import { UploadZone } from "@/components/dashboard/upload-zone";
import { cn } from "@/lib/utils";
import type { ApiVoice } from "@/types";
const BADGE = { PENDING: "Awaiting voice provider", READY: "Ready", FAILED: "Failed" } as const;
export function VoicePicker({ voices, voiceId, onSelect, onFile }: { voices: ApiVoice[]; voiceId?: string; onSelect: (id: string) => void; onFile: (f?: File) => void }) {
  return (<div><h2 className="mb-2 text-sm font-medium">2. Voice</h2>
    {voices.length === 0 && <p className="text-sm text-neutral-500">No voices yet.</p>}
    <ul className="space-y-2">{voices.map((v) => (
      <li key={v.id}><button onClick={() => onSelect(v.id)} aria-pressed={voiceId === v.id} className={cn("flex w-full justify-between rounded-lg border p-2 px-3 text-left text-sm", voiceId === v.id ? "border-accent" : "border-neutral-800")}>
        <span>{v.name}</span><span className="text-xs text-neutral-500">{BADGE[v.status]}</span></button></li>))}</ul>
    <UploadZone accept="audio/*" onFile={onFile} label="Drop a voice sample you have permission to use (≤ 20 MB)" /></div>);
}
