"use client";

import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  PhoneCall,
  QrCode,
  Send,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  ApiError,
  requestUploadUrl,
  submitPublicReport,
  uploadFileToPresignedUrl,
  validateQrToken,
} from "@/lib/api";
import {
  CATEGORY_LABELS,
  INCIDENT_CATEGORIES,
  type IncidentCategory,
  type PublicQrValidationResult,
  type PublicReportConfirmation,
} from "@/lib/types";

const ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

function ReportFormInner() {
  const searchParams = useSearchParams();
  const qrToken = searchParams.get("qr") ?? "";

  const [qrState, setQrState] = useState<
    | { status: "missing" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; data: PublicQrValidationResult }
  >(qrToken ? { status: "loading" } : { status: "missing" });

  const [zoneId, setZoneId] = useState("");
  const [category, setCategory] = useState<IncidentCategory>("CROWDING");
  const [description, setDescription] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [consentAcknowledged, setConsentAcknowledged] = useState(false);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<PublicReportConfirmation | null>(null);

  useEffect(() => {
    if (!qrToken) {
      setQrState({ status: "missing" });
      return;
    }
    let mounted = true;
    setQrState({ status: "loading" });
    validateQrToken(qrToken)
      .then((data) => {
        if (!mounted) return;
        setQrState({ status: "ready", data });
        setZoneId(data.preselected_zone_id ?? data.zones[0]?.zone_id ?? "");
      })
      .catch((err) => {
        if (!mounted) return;
        setQrState({
          status: "error",
          message:
            err instanceof Error
              ? err.message
              : "Could not validate event QR code",
        });
      });
    return () => {
      mounted = false;
    };
  }, [qrToken]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setPhotoError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setPhotoFile(null);
      return;
    }
    if (!ALLOWED_MIMES.includes(file.type as (typeof ALLOWED_MIMES)[number])) {
      setPhotoError("Only JPEG, PNG, or WebP images are supported.");
      setPhotoFile(null);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setPhotoError("Photograph must be 5 MB or smaller.");
      setPhotoFile(null);
      return;
    }
    setPhotoFile(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (qrState.status !== "ready") return;
    if (!consentAcknowledged) {
      setSubmitError("Please acknowledge the reporting and emergency notice.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const mediaKeys: string[] = [];
      if (photoFile) {
        const mime = photoFile.type as "image/jpeg" | "image/png" | "image/webp";
        const { upload_url, media_key } = await requestUploadUrl({
          event_id: qrState.data.event.event_id,
          content_type: mime,
          file_size_bytes: photoFile.size,
        });
        await uploadFileToPresignedUrl(upload_url, photoFile);
        mediaKeys.push(media_key);
      }

      const result = await submitPublicReport({
        qr_token: qrToken,
        zone_id: zoneId,
        category,
        description,
        anonymous,
        consent_acknowledged: true,
        media_keys: mediaKeys,
      });

      setConfirmation(result);
    } catch (err) {
      if (err instanceof ApiError && err.details?.length) {
        setSubmitError(
          `${err.message}: ${err.details.map((d) => d.message).join("; ")}`
        );
      } else {
        setSubmitError(
          err instanceof Error ? err.message : "Failed to submit report"
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (qrState.status === "missing") {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
          <QrCode className="w-10 h-10 text-indigo-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">
            Scan an Event Zone QR Code
          </h1>
          <p className="text-sm text-slate-600">
            Safety reports are tied to a verified event QR code so coordinators
            know which venue and zone need help.
          </p>
          <Link
            href="/events"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Generate a Test QR in Events &amp; QR
          </Link>
        </div>
      </div>
    );
  }

  if (qrState.status === "loading") {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-slate-600 flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
        <span>Verifying event QR code...</span>
      </div>
    );
  }

  if (qrState.status === "error") {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-900 space-y-3">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="w-5 h-5 text-rose-600" />
            <span>Invalid or Unavailable QR Code</span>
          </div>
          <p className="text-sm">{qrState.message}</p>
          <Link
            href="/events"
            className="inline-block text-sm font-semibold text-rose-800 underline"
          >
            Return to Events &amp; QR Generator
          </Link>
        </div>
      </div>
    );
  }

  if (confirmation) {
    return (
      <div className="max-w-xl mx-auto px-4 py-10">
        <div className="rounded-2xl border border-emerald-200 bg-white p-8 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 shrink-0" />
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Report Received
              </h1>
              <p className="text-sm text-slate-600">
                {confirmation.event_name} · {confirmation.zone_name}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
              Your Reference Code
            </div>
            <div className="text-2xl font-mono font-bold tracking-wider text-indigo-700">
              {confirmation.reference_code}
            </div>
            <div className="text-xs text-slate-500">
              Received at:{" "}
              {new Date(confirmation.server_received_at).toLocaleString()} ·
              Status: <strong>{confirmation.public_status}</strong>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            Save this reference code to check status updates. For immediate
            life-threatening emergencies in India, call{" "}
            <a href="tel:112" className="font-bold underline text-amber-800">
              112
            </a>
            .
          </p>

          <div className="flex flex-wrap gap-3">
            <Link
              href={`/status?ref=${encodeURIComponent(confirmation.reference_code)}`}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Track Report Status
            </Link>
            <button
              type="button"
              onClick={() => {
                setConfirmation(null);
                setDescription("");
                setPhotoFile(null);
                setConsentAcknowledged(false);
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Submit Another Report
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { event, preselected_zone_id, zones } = qrState.data;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      {/* Event Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Verified Event Report Form
        </div>
        <h1 className="text-xl font-bold text-slate-900 mt-1">{event.name}</h1>
        <p className="text-sm text-slate-600">
          {event.venue} · {event.timezone}
        </p>
      </div>

      {/* India 112 Reminder */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
        <PhoneCall className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <strong>Immediate Emergency? Call 112.</strong> This form notifies
          event safety coordinators, not emergency services.
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
      >
        {submitError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Zone Selection (Preselected + Manual Correction) */}
        <div>
          <label className="block text-sm font-semibold text-slate-800 mb-1">
            Venue Zone{" "}
            {preselected_zone_id && (
              <span className="text-xs font-normal text-indigo-600">
                (Preselected from QR — change if you moved)
              </span>
            )}
          </label>
          <select
            required
            value={zoneId}
            onChange={(e) => setZoneId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
          >
            {zones.map((z) => (
              <option key={z.zone_id} value={z.zone_id}>
                {z.name} ({z.zone_type})
              </option>
            ))}
          </select>
        </div>

        {/* Category */}
        <div>
          <label className="block text-sm font-semibold text-slate-800 mb-1">
            Incident Category
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as IncidentCategory)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
          >
            {INCIDENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        {/* Description */}
        <div>
          <div className="flex justify-between items-center mb-1">
            <label className="block text-sm font-semibold text-slate-800">
              What is happening?
            </label>
            <span className="text-xs text-slate-500">
              {description.length}/2000
            </span>
          </div>
          <textarea
            required
            minLength={10}
            maxLength={2000}
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the location, hazard, or assistance needed (at least 10 characters)..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* Optional Photo Upload */}
        <div>
          <label className="block text-sm font-semibold text-slate-800 mb-1">
            Optional Photograph (JPEG, PNG, or WebP, max 5 MB)
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
              <Camera className="w-4 h-4 text-slate-600" />
              <span>{photoFile ? "Change Photo" : "Attach Photo"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            {photoFile && (
              <div className="inline-flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800">
                <span>
                  {photoFile.name} ({Math.round(photoFile.size / 1024)} KB)
                </span>
                <button
                  type="button"
                  onClick={() => setPhotoFile(null)}
                  className="text-indigo-600 hover:text-indigo-900"
                  aria-label="Remove photo"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
          {photoError && (
            <p className="text-xs text-rose-600 mt-1">{photoError}</p>
          )}
        </div>

        {/* Anonymous & Consent */}
        <div className="space-y-3 rounded-lg bg-slate-50 border border-slate-200 p-4">
          <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
              className="mt-1 rounded border-slate-300 text-indigo-600"
            />
            <span>
              <strong>Submit anonymously</strong> (no personal identity is
              collected or required).
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              required
              checked={consentAcknowledged}
              onChange={(e) => setConsentAcknowledged(e.target.checked)}
              className="mt-1 rounded border-slate-300 text-indigo-600"
            />
            <span>
              I understand this report is shared with event safety coordinators
              for response coordination, and that for immediate emergencies in
              India I should call <strong>112</strong>.
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Submitting Report...</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>Submit Safety Report</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}

export default function ReportPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-slate-600">
          Loading reporting form...
        </div>
      }
    >
      <ReportFormInner />
    </Suspense>
  );
}
