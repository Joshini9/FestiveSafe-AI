"use client";

import {
  ArrowRight,
  CalendarCog,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  QrCode,
  SearchCheck,
  ShieldAlert,
  Users,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getHealth } from "@/lib/api";
import type { HealthResponse } from "@/lib/types";

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    getHealth()
      .then((res) => {
        if (mounted) {
          setHealth(res);
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setHealthError(
            err instanceof Error ? err.message : "Backend unreachable"
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      {/* Hero */}
      <section className="rounded-2xl bg-white border border-slate-200 p-8 sm:p-10 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-xs font-semibold text-indigo-700">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Phase 1 Core Reporting Workflow</span>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium bg-slate-50 border-slate-200 text-slate-700">
            {health ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  API Online (
                  {health.persistenceMode === "local"
                    ? "Local Dev Adapter"
                    : "DynamoDB"}
                  )
                </span>
              </>
            ) : healthError ? (
              <>
                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                <span>API Offline</span>
              </>
            ) : (
              <span>Checking API...</span>
            )}
          </div>
        </div>

        <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900">
          FestiveSafe AI
        </h1>
        <p className="mt-4 max-w-2xl text-base sm:text-lg text-slate-600">
          Event-specific QR safety reporting, human-verified incident
          coordination, and accountable responder tracking for public gatherings
          and festivals.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/events"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 transition-colors"
          >
            <CalendarCog className="w-4 h-4" />
            <span>Manage Events &amp; Generate QR</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/coordinator"
            className="inline-flex items-center gap-2 rounded-lg bg-white border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
          >
            <ClipboardList className="w-4 h-4" />
            <span>Open Coordinator Queue</span>
          </Link>
          <Link
            href="/status"
            className="inline-flex items-center gap-2 rounded-lg bg-white border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
          >
            <SearchCheck className="w-4 h-4" />
            <span>Check Report Status</span>
          </Link>
        </div>
      </section>

      {/* Workflow Cards */}
      <section className="grid gap-6 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <QrCode className="w-6 h-6 text-indigo-600 mb-3" />
          <h2 className="font-semibold text-slate-900">
            1. QR Zone Reporting
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Organisers generate signed QR codes per venue zone. Attendees scan
            to report issues with preselected zone and optional photo without
            creating an account.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <ClipboardCheck className="w-6 h-6 text-indigo-600 mb-3" />
          <h2 className="font-semibold text-slate-900">
            2. Human Verification
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Coordinators inspect incoming reports verbatim in the live queue,
            filter by category or zone, and verify details before dispatch.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <Users className="w-6 h-6 text-indigo-600 mb-3" />
          <h2 className="font-semibold text-slate-900">
            3. Reference Tracking
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Attendees receive a unique reference code (FS-XXXX-XXXX) to check
            limited public status updates without exposing internal details.
          </p>
        </div>
      </section>
    </div>
  );
}
