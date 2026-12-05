"use client";
import { useRef } from "react";
import { Upload } from "lucide-react";
export function UploadZone({ label, accept, onFile, compact = false }: { label: string; accept: string; onFile: (f?: File) => void; compact?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (<><input ref={ref} type="file" accept={accept} hidden onChange={(e) => onFile(e.target.files?.[0])} />
    <button type="button" onClick={() => ref.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
      className={`flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-neutral-700 text-neutral-400 hover:border-accent ${compact ? "p-2 text-xs" : "mt-3 p-5 text-sm"}`}><Upload size={16} />{label}</button></>);
}
