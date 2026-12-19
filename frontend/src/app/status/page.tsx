"use client";

import { AlertCircle, CheckCircle2, Loader2, Search } from "lucide-react";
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
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Check Report Status
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Enter your reference code (e.g., <code>FS-ABCD-1234</code>) to view
          the latest public status.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex gap-2"
      >
        <input
          type="text"
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="FS-XXXX-XXXX"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Search className="w-4 h-4" />
          )}
          <span>Check</span>
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-sm font-bold text-slate-700">
              {result.reference_code}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{result.public_status}</span>
            </span>
          </div>
          <div className="text-sm text-slate-800 font-medium">
            {result.event_name}
          </div>
          <div className="text-xs text-slate-500">
            Last updated: {new Date(result.updated_at).toLocaleString()}
          </div>
        </div>
      )}
    </div>
  );
}

export default function StatusPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-slate-600">
          Loading status lookup...
        </div>
      }
    >
      <StatusLookupInner />
    </Suspense>
  );
}
