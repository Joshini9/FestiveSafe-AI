"use client";

import { AlertCircle, CheckCircle2, Loader2, PhoneCall, QrCode, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { getPublicStatus } from "@/lib/api";
import type { PublicStatusResult } from "@/lib/types";

function StatusLookupInner() {
  const searchParams = useSearchParams();
  const initialRef = searchParams.get("ref") ?? "";

  const [code, setCode] = useState(initialRef);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicStatusResult | null>(null);

  const performLookup = useCallback(async (refCode: string) => {
    if (!refCode.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await getPublicStatus(refCode);
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not look up reference code"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialRef) {
      performLookup(initialRef);
    }
  }, [initialRef, performLookup]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    performLookup(code);
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-10 space-y-6">
      <div className="rounded-2xl bg-[#24142F] p-6 text-[#FFF8ED] shadow-md border border-[#3B234A]">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F5A623]/15 border border-[#F5A623]/40 px-2.5 py-0.5 text-[11px] font-semibold text-[#F5A623] mb-2">
          Public Access · No Login Required
        </div>
        <h1 className="text-2xl font-bold">Check Report Status</h1>
        <p className="text-sm text-[#B9A5D8] mt-1">
          Enter your reference code (e.g.,{" "}
          <code className="text-[#F5A623]">FS-ABCD-1234</code>) to view the
          latest public status of your report.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm flex flex-col sm:flex-row gap-2.5"
      >
        <input
          type="text"
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="FS-XXXX-XXXX"
          className="flex-1 rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/50 px-3.5 py-2.5 text-sm font-mono uppercase text-[#191820] focus:border-[#D98216] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F5A623] px-5 py-2.5 text-sm font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50 transition-colors"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Search className="w-4 h-4" />
          )}
          <span>Check Status</span>
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 p-4 text-sm text-[#191820] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-[#E65C52] mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="rounded-2xl border border-[#16866A]/40 bg-white p-6 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-base font-bold text-[#24142F]">
              {result.reference_code}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#16866A] px-3 py-1 text-xs font-bold text-white">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{result.public_status}</span>
            </span>
          </div>
          <div className="text-sm text-[#191820] font-semibold">
            {result.event_name}
          </div>
          <div className="text-xs text-[#756B78]">
            Last updated: {new Date(result.updated_at).toLocaleString()}
          </div>
          <p className="text-[11px] text-[#756B78] border-t border-[#E7DCC8] pt-2">
            For your privacy and operational security, only limited status
            updates are displayed publicly.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7DCC8] bg-white p-4 text-xs text-[#756B78]">
        <span className="inline-flex items-center gap-1.5">
          <PhoneCall className="w-3.5 h-3.5 text-[#E65C52]" />
          <span>
            Emergency in India? Call{" "}
            <a href="tel:112" className="font-bold text-[#E65C52] underline">
              112
            </a>
            .
          </span>
        </span>
        <Link
          href="/report"
          className="inline-flex items-center gap-1 font-semibold text-[#24142F] hover:text-[#D98216]"
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>Submit a new report →</span>
        </Link>
      </div>
    </div>
  );
}

export default function StatusPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-[#756B78]">
          Loading status lookup...
        </div>
      }
    >
      <StatusLookupInner />
    </Suspense>
  );
}
