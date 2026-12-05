"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type VerificationState = "checking" | "idle" | "verifying" | "verified" | "invalid" | "expired" | "failed";

export function VerifyEmailForm() {
  const started = useRef(false);
  const [state, setState] = useState<VerificationState>("checking");
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (!token) {
      setState("idle");
      return;
    }

    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    setState("verifying");
    void fetch("/api/email/verification/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).then(async (response) => {
      if (response.ok) {
        setState("verified");
        return;
      }
      const result = await response.json().catch(() => ({})) as { code?: string };
      if (response.status === 400) setState(result.code === "expired" ? "expired" : "invalid");
      else setState("failed");
    }).catch(() => setState("failed"));
  }, []);

  async function resend(event: React.FormEvent) {
    event.preventDefault();
    setResending(true);
    setMessage("");
    try {
      const response = await fetch("/api/email/verification/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string; message?: string };
      setMessage(response.ok ? result.message ?? "If this address has an unverified account, a verification email will be sent." : result.error ?? "Could not submit the request.");
    } catch {
      setMessage("Could not submit the request. Please try again.");
    } finally {
      setResending(false);
    }
  }

  const statusMessages: Partial<Record<VerificationState, string>> = {
    invalid: "This verification link is invalid or has already been used. Request a new link below.",
    expired: "This verification link has expired. Request a new link below.",
    failed: "We couldn't verify this link right now. Please try again.",
  };
  const statusMessage = statusMessages[state];

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 block text-center font-semibold">AVATARA</Link>
        <section className="card space-y-4">
          <h1 className="text-xl font-semibold">Email verification</h1>
          {state === "checking" || state === "verifying" ? (
            <p role="status" className="text-sm text-neutral-300">Checking your verification link...</p>
          ) : state === "verified" ? (
            <>
              <p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">Your email is verified. You can now sign in.</p>
              <Link href="/login" className="btn-primary block w-full text-center">Continue to sign in</Link>
            </>
          ) : (
            <>
              {state === "idle" && <p className="text-sm text-neutral-300">Enter your email and we’ll send a verification link if an unverified account exists.</p>}
              {statusMessage &&               <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{statusMessage}</p>}
              <form onSubmit={resend} className="space-y-3">
                <div>
                  <label htmlFor="verification-email" className="mb-1 block text-sm">Email</label>
                  <input id="verification-email" type="email" autoComplete="email" required className="input" value={email} onChange={(event) => setEmail(event.target.value)} />
                </div>
                <button className="btn-primary w-full" disabled={resending}>
                  {resending ? "Sending request..." : "Resend verification email"}
                </button>
                {message && <p role="status" className="text-sm text-neutral-300">{message}</p>}
              </form>
              <Link href="/login" className="block text-center text-sm text-accent">Return to sign in</Link>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
