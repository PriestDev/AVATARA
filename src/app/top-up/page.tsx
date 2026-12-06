"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, AuthenticationRedirectError } from "@/lib/client-api";

type QuotePack = {
  id: string;
  label: string;
  usdCents: number;
  seconds: number;
  amountNgnKobo: number | null;
};
type Quotes = {
  packs: QuotePack[];
  ngnPerUsd: number | null;
  rateUpdatedAt: string | null;
  providers: { paystack: boolean; nowpayments: boolean };
};
type TopUpStatus = {
  status: "PENDING" | "COMPLETED" | "FAILED" | "EXPIRED";
  purchasedSeconds: number;
};

const formatUsd = (cents: number) => new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
}).format(cents / 100);

const formatNgn = (kobo: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
}).format(kobo / 100);

export default function TopUpPage() {
  const [quotes, setQuotes] = useState<Quotes>();
  const [loadError, setLoadError] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState("");
  const [reference, setReference] = useState("");
  const [checkoutCancelled, setCheckoutCancelled] = useState(false);
  const [topUpStatus, setTopUpStatus] = useState<TopUpStatus>();
  const [statusError, setStatusError] = useState("");

  useEffect(() => {
    api<Quotes>("/api/top-ups/quote")
      .then(setQuotes)
      .catch((error: unknown) => {
        if (error instanceof AuthenticationRedirectError) return;
        setLoadError(error instanceof Error ? error.message : "Could not load time packs.");
      });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("reference");
    setCheckoutCancelled(params.get("cancelled") === "1");
    if (!ref || !/^avt_[a-f\d]{32}$/i.test(ref)) return;
    setReference(ref);

    let stopped = false;
    let timer: number | undefined;
    let attempt = 0;
    const checkStatus = async () => {
      attempt += 1;
      try {
        const status = await api<TopUpStatus>(`/api/top-ups/${encodeURIComponent(ref)}`);
        if (stopped) return;
        setTopUpStatus(status);
        setStatusError("");
        if (status.status === "PENDING" && attempt < 30) {
          timer = window.setTimeout(checkStatus, 8_000);
        }
      } catch (error) {
        if (stopped) return;
        if (error instanceof AuthenticationRedirectError) return;
        setStatusError(error instanceof Error ? error.message : "Could not verify this payment yet.");
        if (attempt < 30) timer = window.setTimeout(checkStatus, 8_000);
      }
    };
    void checkStatus();
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  async function beginCheckout(packId: string, provider: "PAYSTACK" | "NOWPAYMENTS") {
    const busyKey = `${packId}:${provider}`;
    setCheckoutBusy(busyKey);
    setCheckoutError("");
    try {
      const result = await api<{ checkoutUrl: string }>("/api/top-ups", {
        method: "POST",
        body: JSON.stringify({ packId, provider }),
      });
      window.location.assign(result.checkoutUrl);
    } catch (error) {
      if (error instanceof AuthenticationRedirectError) return;
      setCheckoutError(error instanceof Error ? error.message : "Could not start checkout.");
      setCheckoutBusy("");
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/studio" className="mb-3 inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white">
            <ArrowLeft size={14} aria-hidden="true" /> Back to Studio
          </Link>
          <h1 className="text-2xl font-semibold">Top up processing time</h1>
          <p className="mt-1 text-sm text-neutral-400">Choose a time pack. Pay in Naira with Paystack or in crypto with NOWPayments.</p>
        </div>
        <Clock3 size={24} className="text-neutral-400" aria-hidden="true" />
      </header>

      {loadError && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{loadError}</p>}
      {checkoutError && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{checkoutError}</p>}
      {quotes?.ngnPerUsd && quotes.rateUpdatedAt && (
        <p className="text-xs text-neutral-500">
          Paystack amounts are estimates using the latest available USD/NGN market rate ({quotes.ngnPerUsd.toFixed(2)} NGN per USD, updated {new Date(quotes.rateUpdatedAt).toLocaleString()}); the rate is refreshed at checkout.
        </p>
      )}
      {quotes && (!quotes.providers.paystack || !quotes.providers.nowpayments) && (
        <p className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 text-sm text-neutral-400">
          {!quotes.providers.paystack && !quotes.providers.nowpayments
            ? "Checkout is not configured yet. Ask an administrator to configure the payment providers."
            : !quotes.providers.paystack
              ? "Paystack checkout is unavailable; crypto checkout can still be used."
              : "NOWPayments checkout is unavailable; Paystack checkout can still be used."}
        </p>
      )}

      {reference && (
        <section className="card space-y-2 p-4" aria-live="polite">
          {topUpStatus?.status === "COMPLETED" ? (
            <>
              <h2 className="font-medium text-emerald-300">Payment received</h2>
              <p className="text-sm text-neutral-300">{Math.floor(topUpStatus.purchasedSeconds / 60)} minutes have been added to your wallet.</p>
              <Link href="/studio" className="inline-block text-sm text-accent hover:underline">Return to Studio</Link>
            </>
          ) : topUpStatus?.status === "FAILED" || topUpStatus?.status === "EXPIRED" ? (
            <p className="text-sm text-amber-300">This payment was {topUpStatus.status.toLowerCase()}. Choose a pack below to try again.</p>
          ) : checkoutCancelled ? (
            <>
              <h2 className="font-medium">Checkout closed</h2>
              <p className="text-sm text-neutral-400">No top-up has been confirmed. If you already sent a crypto payment, confirmation may still arrive shortly.</p>
              {statusError && <p role="status" className="text-xs text-amber-300">{statusError}</p>}
            </>
          ) : (
            <>
              <h2 className="font-medium">Confirming your payment</h2>
              <p className="text-sm text-neutral-400">This can take a few minutes. Keep this page open while we confirm payment with the provider.</p>
              {statusError && <p role="status" className="text-xs text-amber-300">{statusError}</p>}
            </>
          )}
        </section>
      )}

      {!quotes && !loadError && <p className="text-sm text-neutral-400">Loading time packs…</p>}
      {quotes && (
        <section className="grid gap-4 sm:grid-cols-2" aria-label="Processing time packs">
          {quotes.packs.map((pack) => (
            <article key={pack.id} className="card flex flex-col gap-4 p-5">
              <div>
                <p className="text-sm text-neutral-400">{pack.label} of processing time</p>
                <p className="mt-1 text-3xl font-semibold">{formatUsd(pack.usdCents)}</p>
              </div>
              <div className="mt-auto grid gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!quotes.providers.paystack || pack.amountNgnKobo === null || Boolean(checkoutBusy)}
                  onClick={() => void beginCheckout(pack.id, "PAYSTACK")}
                >
                  {checkoutBusy === `${pack.id}:PAYSTACK`
                    ? "Starting…"
                    : pack.amountNgnKobo === null ? "Paystack unavailable" : `Paystack · ~${formatNgn(pack.amountNgnKobo)}`}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!quotes.providers.nowpayments || Boolean(checkoutBusy)}
                  onClick={() => void beginCheckout(pack.id, "NOWPAYMENTS")}
                >
                  {checkoutBusy === `${pack.id}:NOWPAYMENTS` ? "Starting…" : "Pay with crypto"}
                </Button>
              </div>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
