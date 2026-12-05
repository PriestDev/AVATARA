"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/client-api";
export function ContactForm() {
  const [f, setF] = useState({ name: "", email: "", subject: "", message: "", website: "" });
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "err"; text?: string }>({ kind: "idle" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setState({ kind: "busy" });
    try { await api("/api/contact", { method: "POST", body: JSON.stringify(f) }); setState({ kind: "ok", text: "Thanks — your message was sent." }); setF({ name: "", email: "", subject: "", message: "", website: "" }); }
    catch (x) { setState({ kind: "err", text: (x as Error).message }); }
  }
  return (
    <form onSubmit={submit} className="card space-y-3">
      {(["name", "email", "subject"] as const).map((k) => (<div key={k}><label htmlFor={`c-${k}`} className="mb-1 block text-sm capitalize">{k === "name" ? "Full name" : k}</label><Input id={`c-${k}`} type={k === "email" ? "email" : "text"} required value={f[k]} onChange={set(k)} /></div>))}
      <div><label htmlFor="c-msg" className="mb-1 block text-sm">Message</label><textarea id="c-msg" required minLength={10} rows={5} className="input" value={f.message} onChange={set("message")} /></div>
      <input tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={f.website} onChange={set("website")} />
      {state.text && <p role="status" className={`text-sm ${state.kind === "ok" ? "text-emerald-300" : "text-red-400"}`}>{state.text}</p>}
      <Button disabled={state.kind === "busy"}>{state.kind === "busy" ? "Sending…" : "Send message"}</Button>
    </form>
  );
}
