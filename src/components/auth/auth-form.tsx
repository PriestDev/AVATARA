"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { BRAND } from "@/lib/mock-data";
import { signIn } from "next-auth/react";

type Mode = "login" | "signup" | "forgot";
const T = { login: ["Welcome back", "Sign in"], signup: ["Create your account", "Sign up"], forgot: ["Reset password", "Send reset link"] } as const;

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [show, setShow] = useState(false); const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!/^\S+@\S+\.\S+$/.test(email)) err.email = "Enter a valid email.";
    if (mode !== "forgot" && password.length < 8) err.password = "Use at least 8 characters.";
    setErrors(err); if (Object.keys(err).length) return;
    setBusy(true);
    void (async () => {
      try {
        if (mode === "forgot") { setErrors({ form: "Password reset is not available yet." }); return; }
        if (mode === "signup") {
          const r = await fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
          if (!r.ok) { setErrors({ form: ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Sign up failed." }); return; }
        }
        const res = await signIn("credentials", { email, password, redirect: false });
        if (res?.error) { setErrors({ form: "Invalid email or password." }); return; }
        router.push("/dashboard");
      } finally { setBusy(false); }
    })();
  }

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 block text-center font-semibold">{BRAND}</Link>
        <div className="card">
          <h1 className="mb-1 text-xl font-semibold">{T[mode][0]}</h1>
          <p className="mb-5 text-sm text-neutral-400"></p>
          {done ? <p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">If this were live, a reset link would be sent to {email}.</p> : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              {mode !== "forgot" && <>
                <button type="button" className="btn-ghost w-full">Continue with Google (visual only)</button>
                <div className="text-center text-xs text-neutral-500">or</div></>}
              <div><label htmlFor="email" className="mb-1 block text-sm">Email</label>
                <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} />
                {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email}</p>}</div>
              {mode !== "forgot" && <div><label htmlFor="pw" className="mb-1 block text-sm">Password</label>
                <div className="relative"><input id="pw" type={show ? "text" : "password"} className="input pr-10" value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} className="absolute right-3 top-2.5 text-neutral-400">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
                {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password}</p>}</div>}
              {mode === "login" && <div className="flex items-center justify-between text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" defaultChecked /> Remember me</label>
                <Link href="/forgot-password" className="text-accent">Forgot?</Link></div>}
              {errors.form && <p role="alert" className="text-sm text-red-400">{errors.form}</p>}
              <button className="btn-primary w-full" disabled={busy}>{busy ? "Please wait…" : T[mode][1]}</button>
            </form>)}
        </div>
        <p className="mt-4 text-center text-sm text-neutral-400">
          {mode === "login" ? <>No account? <Link href="/signup" className="text-accent">Sign up</Link></> : <>Have an account? <Link href="/login" className="text-accent">Sign in</Link></>}
        </p>
      </div>
    </main>
  );
}
