"use client";

import {
  ArrowRight,
  CalendarCog,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  GitMerge,
  MapPin,
  PhoneCall,
  QrCode,
  SearchCheck,
  Sparkles,
  UserCheck,
  WifiOff,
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      {/* Festive Premium Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#24142F] via-[#2C183A] to-[#191820] p-7 sm:p-12 text-[#FFF8ED] shadow-xl border border-[#3B234A]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-[#F5A623]/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-[#E65C52]/10 blur-3xl"
        />

        <div className="relative space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#F5A623]/15 border border-[#F5A623]/40 px-3.5 py-1 text-xs font-semibold text-[#F5A623]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI-Powered Festival Safety · No Account Required for Attendees</span>
            </div>

            <div className="inline-flex items-center gap-2 rounded-full border border-[#B9A5D8]/30 bg-[#191820]/70 px-3.5 py-1 text-xs font-medium text-[#FFF8ED]">
              {health ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#16866A]" />
                  <span>
                    API Online (
                    {health.persistenceMode === "local"
                      ? "Local Dev"
                      : "DynamoDB"}
                    )
                  </span>
                </>
              ) : healthError ? (
                <>
                  <XCircle className="w-3.5 h-3.5 text-[#E65C52]" />
                  <span>API Offline</span>
                </>
              ) : (
                <span className="text-[#B9A5D8]">Checking API...</span>
              )}
            </div>
          </div>

          <div className="max-w-3xl space-y-4">
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#FFF8ED] leading-tight">
              Safer Public Celebrations with{" "}
              <span className="text-[#F5A623]">Instant QR Reporting</span> &amp;{" "}
              Human-Verified AI Triage
            </h1>
            <p className="text-base sm:text-lg text-[#B9A5D8] leading-relaxed">
              FestiveSafe AI lets festival attendees report safety hazards in
              seconds without signing in, while equipping event coordinators and
              field responders with AI-assisted structuring, duplicate detection,
              live zone maps, and accountable audit trails.
            </p>
          </div>

          {/* Primary Public CTAs + Staff Shortcuts */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/report"
              className="inline-flex items-center gap-2 rounded-xl bg-[#F5A623] px-5 py-3 text-sm font-bold text-[#191820] shadow-md hover:bg-[#D98216] transition-colors"
            >
              <QrCode className="w-4 h-4" />
              <span>Report an Issue (No Login)</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/status"
              className="inline-flex items-center gap-2 rounded-xl border border-[#FFF8ED]/30 bg-[#FFF8ED]/10 px-5 py-3 text-sm font-semibold text-[#FFF8ED] hover:bg-[#FFF8ED]/20 transition-colors"
            >
              <SearchCheck className="w-4 h-4 text-[#F5A623]" />
              <span>Check Incident Status</span>
            </Link>
            <Link
              href="/coordinator"
              className="inline-flex items-center gap-2 rounded-xl border border-[#B9A5D8]/30 bg-[#191820]/60 px-4 py-3 text-sm font-medium text-[#B9A5D8] hover:text-[#FFF8ED] hover:border-[#F5A623]/40 transition-colors"
            >
              <ClipboardList className="w-4 h-4" />
              <span>Coordinator Queue</span>
            </Link>
            <Link
              href="/events"
              className="inline-flex items-center gap-2 rounded-xl border border-[#B9A5D8]/30 bg-[#191820]/60 px-4 py-3 text-sm font-medium text-[#B9A5D8] hover:text-[#FFF8ED] hover:border-[#F5A623]/40 transition-colors"
            >
              <CalendarCog className="w-4 h-4" />
              <span>Events &amp; QR</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Emergency 112 Safety Clarification */}
      <section className="rounded-2xl border-l-4 border-l-[#E65C52] border border-[#E7DCC8] bg-white p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E65C52]/15 text-[#E65C52]">
            <PhoneCall className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[#24142F]">
              Immediate Life-Threatening Emergency? Call 112 First
            </h2>
            <p className="text-xs sm:text-sm text-[#756B78] mt-0.5">
              FestiveSafe AI connects attendees with on-site event safety teams
              and does not replace police, fire, or ambulance services.
            </p>
          </div>
        </div>
        <a
          href="tel:112"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#E65C52] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#cf4c43] transition-colors shrink-0"
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span>Call 112 Now</span>
        </a>
      </section>

      {/* Core 3-Step Workflow */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#D98216]">
              End-to-End Safety Loop
            </span>
            <h2 className="text-2xl font-bold text-[#24142F]">
              From Zone QR Scan to Verified Resolution
            </h2>
          </div>
          <span className="text-xs text-[#756B78]">
            Scan QR → Submit → Track with Reference Code
          </span>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#24142F] text-[#F5A623]">
              <QrCode className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-[#24142F]">
              1. Public QR Zone Reporting
            </h3>
            <p className="text-sm text-[#756B78] leading-relaxed">
              Attendees scan a signed venue QR code to open the mobile form with
              the zone preselected—no registration or login required. Supports up
              to 3 photos and offline IndexedDB queuing.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#24142F] text-[#F5A623]">
              <Sparkles className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-[#24142F]">
              2. AI Structuring &amp; Duplicate Matching
            </h3>
            <p className="text-sm text-[#756B78] leading-relaxed">
              Amazon Bedrock (with deterministic fallback) structures category,
              urgency, and location clues while keeping original attendee text
              verbatim. Coordinators verify AI suggestions and link duplicate
              reports without merging originals.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#16866A]/15 text-[#16866A]">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-[#24142F]">
              3. Accountable Dispatch &amp; Tracking
            </h3>
            <p className="text-sm text-[#756B78] leading-relaxed">
              Coordinators assign field responders with acknowledgement deadlines
              and review resolution notes before closure. Attendees track safe,
              limited updates via their <code className="text-[#24142F]">FS-XXXX-XXXX</code> code.
            </p>
          </div>
        </div>
      </section>

      {/* Platform Capabilities Grid */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-2">
          <WifiOff className="w-5 h-5 text-[#D98216]" />
          <h3 className="text-sm font-bold text-[#24142F]">
            Offline-First Queue
          </h3>
          <p className="text-xs text-[#756B78]">
            Crowded venues lose signal. IndexedDB saves reports &amp; photos
            locally and syncs automatically upon reconnection with deduplication.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-2">
          <GitMerge className="w-5 h-5 text-[#D98216]" />
          <h3 className="text-sm font-bold text-[#24142F]">
            Related &amp; Duplicate Links
          </h3>
          <p className="text-xs text-[#756B78]">
            Same-event similarity scoring flags probable duplicates while
            preserving every original attendee submission.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-2">
          <MapPin className="w-5 h-5 text-[#16866A]" />
          <h3 className="text-sm font-bold text-[#24142F]">
            Venue Zone Map
          </h3>
          <p className="text-xs text-[#756B78]">
            Static coordinate map highlights medical aid tents, emergency exits,
            and live incident clusters without paid map APIs.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-2">
          <UserCheck className="w-5 h-5 text-[#24142F]" />
          <h3 className="text-sm font-bold text-[#24142F]">
            Role-Locked Staff Ops
          </h3>
          <p className="text-xs text-[#756B78]">
            Dedicated portals for Admins, Coordinators, and Responders backed by
            immutable audit history and RBAC.{" "}
            <Link href="/login" className="font-semibold text-[#D98216] underline">
              Staff Sign In
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
