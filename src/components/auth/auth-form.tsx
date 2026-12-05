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
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [show, setShow] = useState(false); const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); const [registrationSubmitted, setRegistrationSubmitted] = useState(false);
  const [resendBusy, setResendBusy] = useState(false); const [resendMessage, setResendMessage] = useState("");

  async function resendVerification() {
    setResendBusy(true);
    setResendMessage("");
    try {
      const response = await fetch("/api/email/verification/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
      setResendMessage(response.ok ? result.message ?? "If this address has an unverified account, a verification email will be sent." : result.error ?? "Could not submit the request.");
    } catch {
      setResendMessage("Could not submit the request. Please try again.");
    } finally {
      setResendBusy(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (mode === "signup" && (!name.trim() || name.trim().length > 80)) err.name = "Enter a name of 1-80 characters.";
    if (!/^\S+@\S+\.\S+$/.test(email)) err.email = "Enter a valid email.";
    if (mode !== "forgot" && password.length < 8) err.password = "Use at least 8 characters.";
    setErrors(err); if (Object.keys(err).length) return;
    setBusy(true);
    void (async () => {
      try {
        if (mode === "forgot") { setErrors({ form: "Password reset is not available yet." }); return; }
        if (mode === "signup") {
          const r = await fetch("/api/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), email, password }) });
          if (!r.ok) { setErrors({ form: ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Sign up failed." }); return; }
          setRegistrationSubmitted(true);
          return;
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
          <p className="mb-5 text-sm text-neutral-400">{mode === "signup" ? "Create an account to get started." : ""}</p>
          {registrationSubmitted ? (
            <div className="space-y-4" role="status">
              <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">
                Your request was received. If an account can be created for this address, a verification email should arrive shortly. If it doesn't, retry later or check the mail server configuration.
              </p>
              <button type="button" className="btn-ghost w-full" disabled={resendBusy} onClick={() => void resendVerification()}>
                {resendBusy ? "Sending request..." : "Resend verification email"}
              </button>
              {resendMessage && <p className="text-sm text-neutral-300">{resendMessage}</p>}
              <Link href="/login" className="block text-center text-sm text-accent">Return to sign in</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              {mode !== "forgot" && <>
                <button type="button" className="btn-ghost w-full">Continue with Google (visual only)</button>
                <div className="text-center text-xs text-neutral-500">or</div></>}
              {mode === "signup" && <div><label htmlFor="name" className="mb-1 block text-sm">Name</label>
                <input id="name" type="text" autoComplete="name" maxLength={80} required className="input" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} />
                {errors.name && <p className="mt-1 text-xs text-red-400">{errors.name}</p>}</div>}
              <div><label htmlFor="email" className="mb-1 block text-sm">Email</label>
                <input id="email" type="email" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} />
                {errors.email && <p className="mt-1 text-xs text-red-400">{errors.email}</p>}</div>
              {mode !== "forgot" && <div><label htmlFor="pw" className="mb-1 block text-sm">Password</label>
                <div className="relative"><input id="pw" type={show ? "text" : "password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} className="input pr-10" value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} className="absolute right-3 top-2.5 text-neutral-400">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
                {errors.password && <p className="mt-1 text-xs text-red-400">{errors.password}</p>}</div>}
              {mode === "login" && <div className="flex items-center justify-between text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" defaultChecked /> Remember me</label>
                <Link href="/forgot-password" className="text-accent">Forgot?</Link></div>}
              {errors.form && <p role="alert" className="text-sm text-red-400">{errors.form}</p>}
              <button className="btn-primary w-full" disabled={busy}>{busy ? "Please wait…" : T[mode][1]}</button>
              {mode === "login" && <p className="text-center text-sm text-neutral-400">Need to verify your email? <Link href="/verify-email" className="text-accent">Resend verification</Link></p>}
            </form>)}
        </div>
        <p className="mt-4 text-center text-sm text-neutral-400">
          {mode === "login" ? <>No account? <Link href="/signup" className="text-accent">Sign up</Link></> : <>Have an account? <Link href="/login" className="text-accent">Sign in</Link></>}
        </p>
      </div>
    </main>
  );
}
