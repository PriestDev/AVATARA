"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Creator } from "@/components/dashboard/creator";
import { SignOutDialog } from "@/components/dashboard/sign-out-dialog";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/lib/mock-data";
import { api, hueOf } from "@/lib/client-api";
import type { ApiCharacter, ApiSession } from "@/types";

type Me = { id: string; name: string | null; email: string; usage: { minutes: number; sessions: number; characters: number } };
export default function Dashboard() {
  const [me, setMe] = useState<Me | null>(null); const [chars, setChars] = useState<ApiCharacter[]>([]); const [sessions, setSessions] = useState<ApiSession[]>([]);
  const [ready, setReady] = useState(false); const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  useEffect(() => {
    Promise.all([api<Me>("/api/me"), api<ApiCharacter[]>("/api/characters"), api<ApiSession[]>("/api/sessions")])
      .then(([m, c, s]) => { setMe(m); setChars(c); setSessions(s); }).catch((e: Error) => setErr(e.message)).finally(() => setReady(true));
  }, []);
  async function remove(id: string) {
    setErr("");
    try { await api(`/api/characters/${id}`, { method: "DELETE" }); setChars((p) => p.filter((c) => c.id !== id)); } catch (e) { setErr((e as Error).message); }
  }
  const mine = chars.filter((c) => c.userId === me?.id);
  const stats = me ? [["Minutes used", String(me.usage.minutes)], ["Characters", String(me.usage.characters)], ["Sessions", String(me.usage.sessions)]] : [];
  return (
    <div className="min-h-screen">
      <header className="border-b border-neutral-900"><div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 text-sm">
        <Link href="/" className="font-semibold">{BRAND}</Link>
        <div className="flex items-center gap-4"><Link href="/studio" className="text-neutral-200 hover:text-white">Studio</Link><Link href="/settings" className="text-neutral-400 hover:text-white">Integrations</Link><span className="text-neutral-400">{me?.email}</span><SignOutDialog /></div></div></header>
      <main className="mx-auto max-w-6xl space-y-8 px-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">Welcome{me?.name ? `, ${me.name}` : ""}</h1>
          <Button onClick={() => setOpen(!open)}><Plus size={16} />{open ? "Close" : "Create new character"}</Button></div>
        {err && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{err}</p>}
        <section className="grid gap-4 sm:grid-cols-3">{stats.map(([l, v]) => <div key={l} className="card"><p className="text-sm text-neutral-400">{l}</p><p className="mt-1 text-2xl font-semibold">{v}</p></div>)}</section>
        {open && <Creator library={chars.filter((c) => c.userId === null)} onSaved={(c) => { setChars((p) => [c, ...p]); setMe((m) => m && { ...m, usage: { ...m.usage, characters: m.usage.characters + 1 } }); }} />}
        <section><h2 className="mb-3 font-medium">My characters</h2>
          {!ready ? <div className="h-24 animate-pulse rounded-xl bg-neutral-900" /> : mine.length === 0 ? <p className="card text-sm text-neutral-400">No characters yet. Create one to get started.</p> :
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{mine.map((c) => (
              <div key={c.id} className="card p-3"><Avatar c={{ name: c.name, image: c.imageUrl ?? undefined, hue: hueOf(c.id) }} className="mb-2 aspect-square w-full rounded-lg text-3xl" />
                <div className="flex items-center justify-between text-sm"><span>{c.name}</span><button aria-label={`Delete ${c.name}`} onClick={() => remove(c.id)} className="text-neutral-500 hover:text-red-400"><Trash2 size={14} /></button></div></div>))}</div>}</section>
        <section><h2 className="mb-3 font-medium">Recent sessions</h2>
          {!ready ? <div className="h-16 animate-pulse rounded-xl bg-neutral-900" /> : sessions.length === 0 ? <p className="card text-sm text-neutral-400">No sessions yet.</p> :
            <ul className="space-y-2">{sessions.slice(0, 5).map((s) => <li key={s.id} className="card flex justify-between py-3 text-sm"><span>{s.character.name} · {s.status.toLowerCase()}{s.duration != null && ` · ${Math.round(s.duration / 60)} min`}</span><span className="text-neutral-500">{new Date(s.startedAt).toLocaleString()}</span></li>)}</ul>}</section>
      </main>
    </div>
  );
}
