"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { CharacterPicker } from "@/components/character/character-picker";
import { VoicePicker } from "@/components/voice/voice-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, hueOf, uploadFile, uploadPrivateAudio } from "@/lib/client-api";
import type { ApiCharacter, ApiVoice } from "@/types";

export function Creator({ library, onSaved }: { library: ApiCharacter[]; onSaved: (c: ApiCharacter) => void }) {
  const router = useRouter();
  const [base, setBase] = useState<ApiCharacter | undefined>(library[0]);
  const [file, setFile] = useState<File>(); const [preview, setPreview] = useState<string>();
  const [voices, setVoices] = useState<ApiVoice[]>([]); const [voiceId, setVoiceId] = useState<string>();
  const [name, setName] = useState(""); const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  const fail = (text: string) => { setMsg({ ok: false, text }); return null; };

  useEffect(() => { api<ApiVoice[]>("/api/voices").then((v) => { setVoices(v); setVoiceId(v[0]?.id); }).catch((e: Error) => fail(e.message)); }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pickImage(f?: File) {
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 5e6) return void fail("Use a JPG, PNG or WebP image under 5 MB.");
    setFile(f); setPreview(URL.createObjectURL(f)); setMsg(null);
  }
  async function pickAudio(f?: File) {
    if (!f) return;
    if (!consent) return void fail("Confirm you have permission to use this voice first.");
    if (!f.type.startsWith("audio/") || f.size > 20e6) return void fail("Use an audio file under 20 MB.");
    setBusy(true);
    try {
      const sampleAssetId = await uploadPrivateAudio(f, setProgress);
      const v = await api<ApiVoice>("/api/voices", { method: "POST", body: JSON.stringify({ name: f.name.replace(/\.[^.]+$/, "").slice(0, 80), sampleAssetId, consent: true }) });
      setVoices((p) => [v, ...p]); setVoiceId(v.id); setMsg({ ok: true, text: v.status === "READY" ? "Voice clone created." : "Voice sample uploaded; clone is awaiting provider setup." });
    } catch (e) { fail((e as Error).message); } finally { setBusy(false); setProgress(null); }
  }
  async function save(): Promise<ApiCharacter | null> {
    if (!name.trim()) return fail("Give your character a name.");
    if (!consent) return fail("Please confirm you have permission to use these assets.");
    setBusy(true);
    try {
      const imageUrl = file ? await uploadFile(file, "IMAGE", setProgress) : undefined;
      const defaultVoiceId = voices.find((v) => v.id === voiceId && v.userId !== null && v.status === "READY")?.id;
      const c = await api<ApiCharacter>("/api/characters", { method: "POST", body: JSON.stringify({ name: name.trim(), description: base?.description ?? undefined, imageUrl, defaultVoiceId, consent: true }) });
      onSaved(c); setMsg({ ok: true, text: `Saved “${c.name}”.` }); return c;
    } catch (e) { return fail((e as Error).message); } finally { setBusy(false); setProgress(null); }
  }
  async function start() {
    const c = await save(); if (!c) return;
    try {
      const s = await api<{ sessionId: string }>("/api/sessions", { method: "POST", body: JSON.stringify({ characterId: c.id, voiceId }) });
      sessionStorage.setItem(`av.call.${s.sessionId}`, JSON.stringify(s)); router.push(`/call/${s.sessionId}`);
    } catch (e) { fail((e as Error).message); }
  }

  return (
    <section className="card grid gap-8 md:grid-cols-[280px_1fr]" aria-label="Character creation">
      <div><Avatar c={{ name: name || base?.name || "?", image: preview, hue: hueOf(base?.id ?? "x") }} className="aspect-[4/5] w-full rounded-xl text-7xl" />
        <p className="mt-3 font-medium">{name || base?.name || "Unnamed"}</p><p className="text-sm text-neutral-400">Voice: {voices.find((v) => v.id === voiceId)?.name ?? "none"}</p></div>
      <div className="space-y-6">
        <CharacterPicker library={library} base={base} hasFile={!!file} onSelect={(c) => { setBase(c); setFile(undefined); setPreview(undefined); }} onFile={pickImage} />
        <VoicePicker voices={voices} voiceId={voiceId} onSelect={setVoiceId} onFile={pickAudio} />
        <div><label htmlFor="cname" className="mb-2 block text-sm font-medium">3. Name</label><Input id="cname" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Study buddy" /></div>
        <label className="flex items-start gap-2 text-sm text-neutral-300"><input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />I confirm I own, or have permission to use, any uploaded voice and image. Characters and voices are AI-generated.</label>
        {progress !== null && <div className="h-1.5 rounded bg-neutral-800" role="progressbar" aria-valuenow={progress}><div className="h-full rounded bg-accent" style={{ width: `${progress}%` }} /></div>}
        {msg && <p role="status" className={`rounded-lg p-3 text-sm ${msg.ok ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}>{msg.ok && <Check size={14} className="mr-1 inline" />}{msg.text}</p>}
        <div className="flex gap-3"><Button variant="outline" disabled={busy} onClick={save}>Save character</Button><Button disabled={busy} onClick={start}>{busy ? "Working…" : "Start call"}</Button></div>
      </div>
    </section>
  );
}
