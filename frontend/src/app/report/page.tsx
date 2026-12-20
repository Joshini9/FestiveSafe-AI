"use client";

import {
  AlertCircle,
  Camera,
  CheckCircle2,
  CloudOff,
  Loader2,
  PhoneCall,
  QrCode,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  requestUploadUrl,
  submitPublicReport,
  uploadFileToPresignedUrl,
  validateQrToken,
} from "@/lib/api";
import {
  enqueueOfflineReport,
  listOfflineReports,
  removeOfflineReport,
  updateOfflineReport,
  type PendingOfflineReport,
} from "@/lib/offline-queue";
import {
  CATEGORY_LABELS,
  INCIDENT_CATEGORIES,
  type IncidentCategory,
  type PublicQrValidationResult,
  type PublicReportConfirmation,
} from "@/lib/types";

const ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_PHOTOS = 3;
const QR_CACHE_PREFIX = "festivesafe_qr_cache:";

function getQrCacheKey(token: string): string {
  return `${QR_CACHE_PREFIX}${token.slice(0, 64)}`;
}

function generateClientSubmissionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sub_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (err instanceof ApiError) {
    return (
      err.status === 0 ||
      err.code === "NETWORK_ERROR" ||
      err.code === "UPLOAD_NETWORK_ERROR"
    );
  }
  return err instanceof TypeError;
}

function ReportFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qrToken = searchParams.get("qr") ?? "";
  const [manualQrInput, setManualQrInput] = useState("");

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const [qrState, setQrState] = useState<
    | { status: "missing" }
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; data: PublicQrValidationResult; fromCache?: boolean }
  >(qrToken ? { status: "loading" } : { status: "missing" });

  const [zoneId, setZoneId] = useState("");
  const [category, setCategory] = useState<IncidentCategory>("CROWDING");
  const [description, setDescription] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [consentAcknowledged, setConsentAcknowledged] = useState(false);

  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<PublicReportConfirmation | null>(null);
  const [offlineSavedBanner, setOfflineSavedBanner] = useState<string | null>(
    null
  );

  const [pendingReports, setPendingReports] = useState<PendingOfflineReport[]>(
    []
  );
  const [syncedConfirmations, setSyncedConfirmations] = useState<
    PublicReportConfirmation[]
  >([]);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const syncingRef = useRef(false);

  const refreshQueue = useCallback(async () => {
    const items = await listOfflineReports();
    setPendingReports(items);
    return items;
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (syncingRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const items = await listOfflineReports();
    if (items.length === 0) return;

    syncingRef.current = true;
    setSyncingQueue(true);
    try {
      for (const item of items) {
        if (typeof navigator !== "undefined" && !navigator.onLine) break;
        if (item.status === "SYNCING") continue;

        await updateOfflineReport(item.client_submission_id, {
          status: "SYNCING",
          error_message: undefined,
          attempts: item.attempts + 1,
        });
        await refreshQueue();

        try {
          const mediaKeys: string[] = [];
          for (const photo of item.photos) {
            const { upload_url, media_key } = await requestUploadUrl({
              event_id: item.event_id,
              content_type: photo.type,
              file_size_bytes: photo.size,
            });
            const fileObj = new File([photo.blob], photo.name, {
              type: photo.type,
            });
            await uploadFileToPresignedUrl(upload_url, fileObj);
            mediaKeys.push(media_key);
          }

          const confirmed = await submitPublicReport({
            qr_token: item.qr_token,
            zone_id: item.zone_id,
            category: item.category,
            description: item.description,
            anonymous: item.anonymous,
            consent_acknowledged: item.consent_acknowledged,
            media_keys: mediaKeys,
            client_submission_id: item.client_submission_id,
          });

          await removeOfflineReport(item.client_submission_id);
          setSyncedConfirmations((prev) => [confirmed, ...prev]);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Sync failed; will retry";
          await updateOfflineReport(item.client_submission_id, {
            status: isNetworkFailure(err) ? "PENDING" : "FAILED",
            error_message: message,
          });
        }
        await refreshQueue();
      }
    } finally {
      syncingRef.current = false;
      setSyncingQueue(false);
    }
  }, [refreshQueue]);

  useEffect(() => {
    refreshQueue().then((items) => {
      if (items.length > 0 && typeof navigator !== "undefined" && navigator.onLine) {
        syncOfflineQueue();
      }
    });

    function handleOnline() {
      setIsOnline(true);
      syncOfflineQueue();
    }
    function handleOffline() {
      setIsOnline(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [refreshQueue, syncOfflineQueue]);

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
        try {
          window.localStorage.setItem(
            getQrCacheKey(qrToken),
            JSON.stringify(data)
          );
        } catch {
          // ignore storage quota errors
        }
        setQrState({ status: "ready", data });
        setZoneId(data.preselected_zone_id ?? data.zones[0]?.zone_id ?? "");
      })
      .catch((err) => {
        if (!mounted) return;
        if (isNetworkFailure(err)) {
          try {
            const cachedRaw = window.localStorage.getItem(
              getQrCacheKey(qrToken)
            );
            if (cachedRaw) {
              const cached = JSON.parse(cachedRaw) as PublicQrValidationResult;
              setQrState({ status: "ready", data: cached, fromCache: true });
              setZoneId(
                cached.preselected_zone_id ?? cached.zones[0]?.zone_id ?? ""
              );
              return;
            }
          } catch {
            // ignore cache read error
          }
        }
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
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (selected.length === 0) return;

    const combined = [...photoFiles];
    for (const file of selected) {
      if (combined.length >= MAX_PHOTOS) {
        setPhotoError(`At most ${MAX_PHOTOS} photographs can be attached.`);
        break;
      }
      if (!ALLOWED_MIMES.includes(file.type as (typeof ALLOWED_MIMES)[number])) {
        setPhotoError(
          `Unsupported file "${file.name}". Only JPEG, PNG, or WebP images are allowed.`
        );
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setPhotoError(
          `"${file.name}" exceeds the 5 MB per-photograph limit.`
        );
        continue;
      }
      const duplicate = combined.some(
        (existing) =>
          existing.name === file.name &&
          existing.size === file.size &&
          existing.lastModified === file.lastModified
      );
      if (!duplicate) {
        combined.push(file);
      }
    }
    setPhotoFiles(combined);
  }

  function removePhotoAt(index: number) {
    setPhotoFiles((prev) => prev.filter((_, idx) => idx !== index));
    setPhotoError(null);
  }

  async function queueCurrentReportOffline(
    readyData: PublicQrValidationResult,
    submissionId: string,
    reason?: string
  ) {
    const selectedZone = readyData.zones.find((z) => z.zone_id === zoneId);
    const queued: PendingOfflineReport = {
      client_submission_id: submissionId,
      qr_token: qrToken,
      event_id: readyData.event.event_id,
      event_name: readyData.event.name,
      zone_id: zoneId,
      zone_name: selectedZone?.name ?? zoneId,
      category,
      description: description.trim(),
      anonymous,
      consent_acknowledged: true,
      photos: photoFiles.map((f) => ({
        name: f.name,
        type: f.type as "image/jpeg" | "image/png" | "image/webp",
        size: f.size,
        blob: f,
      })),
      status: "PENDING",
      ...(reason ? { error_message: reason } : {}),
      attempts: 0,
      created_at: new Date().toISOString(),
    };
    await enqueueOfflineReport(queued);
    await refreshQueue();
    setDescription("");
    setPhotoFiles([]);
    setConsentAcknowledged(false);
    setOfflineSavedBanner(
      "No internet connection detected. Your report and attached photos have been saved securely on this device and will upload automatically once connectivity returns. Do not assume coordinators have received it until synced."
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (qrState.status !== "ready") return;
    if (!consentAcknowledged) {
      setSubmitError("Please acknowledge the reporting and emergency notice.");
      return;
    }
    if (description.trim().length < 10) {
      setSubmitError("Please describe the incident in at least 10 characters.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    setOfflineSavedBanner(null);

    const clientSubmissionId = generateClientSubmissionId();

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        await queueCurrentReportOffline(qrState.data, clientSubmissionId);
      } catch (queueErr) {
        setSubmitError(
          queueErr instanceof Error
            ? queueErr.message
            : "Unable to save report offline."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      const mediaKeys: string[] = [];
      for (const file of photoFiles) {
        const mime = file.type as "image/jpeg" | "image/png" | "image/webp";
        const { upload_url, media_key } = await requestUploadUrl({
          event_id: qrState.data.event.event_id,
          content_type: mime,
          file_size_bytes: file.size,
        });
        await uploadFileToPresignedUrl(upload_url, file);
        mediaKeys.push(media_key);
      }

      const result = await submitPublicReport({
        qr_token: qrToken,
        zone_id: zoneId,
        category,
        description: description.trim(),
        anonymous,
        consent_acknowledged: true,
        media_keys: mediaKeys,
        client_submission_id: clientSubmissionId,
      });

      setConfirmation(result);
    } catch (err) {
      if (isNetworkFailure(err)) {
        try {
          await queueCurrentReportOffline(
            qrState.data,
            clientSubmissionId,
            "Saved offline after connection dropped during submission."
          );
          return;
        } catch (queueErr) {
          setSubmitError(
            queueErr instanceof Error
              ? queueErr.message
              : "Network error and failed to store offline draft."
          );
          return;
        }
      }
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

  async function handleDiscardPending(clientSubmissionId: string) {
    await removeOfflineReport(clientSubmissionId);
    await refreshQueue();
  }

  function handleOpenManualQr(e: React.FormEvent) {
    e.preventDefault();
    const raw = manualQrInput.trim();
    if (!raw) return;
    let extracted = raw;
    try {
      if (raw.startsWith("http://") || raw.startsWith("https://")) {
        const u = new URL(raw);
        extracted = u.searchParams.get("qr") ?? raw;
      } else if (raw.includes("qr=")) {
        const idx = raw.indexOf("qr=");
        extracted = decodeURIComponent(raw.slice(idx + 3).split("&")[0] ?? raw);
      }
    } catch {
      extracted = raw;
    }
    router.push(`/report?qr=${encodeURIComponent(extracted)}`);
  }

  const offlineQueueSection = (pendingReports.length > 0 ||
    syncedConfirmations.length > 0) && (
    <div className="space-y-4">
      {pendingReports.length > 0 && (
        <section className="rounded-2xl border border-[#D98216]/45 bg-[#F5A623]/10 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#24142F]">
              <CloudOff className="w-4 h-4 text-[#D98216]" />
              <span>
                Pending Offline Reports ({pendingReports.length}) — Not Yet
                Received by Coordinators
              </span>
            </div>
            <button
              type="button"
              disabled={!isOnline || syncingQueue}
              onClick={syncOfflineQueue}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#24142F] px-3 py-1.5 text-xs font-semibold text-[#FFF8ED] hover:bg-[#382148] disabled:opacity-50"
            >
              {syncingQueue ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isOnline ? "Retry Sync Now" : "Waiting for Network"}</span>
            </button>
          </div>
          <div className="space-y-2">
            {pendingReports.map((item) => (
              <div
                key={item.client_submission_id}
                className="rounded-xl border border-[#E7DCC8] bg-white p-3 text-xs space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#24142F]">
                    {item.event_name} · {item.zone_name} ({item.category})
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.status === "SYNCING"
                          ? "bg-[#24142F] text-[#F5A623]"
                          : item.status === "FAILED"
                            ? "bg-[#E65C52]/15 text-[#E65C52]"
                            : "bg-[#F5A623]/20 text-[#24142F]"
                      }`}
                    >
                      {item.status}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleDiscardPending(item.client_submission_id)
                      }
                      className="text-[#756B78] hover:text-[#E65C52]"
                      aria-label="Discard queued report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-[#191820] line-clamp-2">{item.description}</p>
                <div className="text-[11px] text-[#756B78] flex flex-wrap gap-3">
                  <span>Queued: {new Date(item.created_at).toLocaleString()}</span>
                  {item.photos.length > 0 && (
                    <span>Photos attached: {item.photos.length}</span>
                  )}
                  {item.error_message && (
                    <span className="text-[#E65C52]">{item.error_message}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {syncedConfirmations.length > 0 && (
        <section className="rounded-2xl border border-[#16866A]/40 bg-[#16866A]/10 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#16866A]">
            <CheckCircle2 className="w-4 h-4" />
            <span>Recently Synced Offline Reports</span>
          </div>
          <div className="space-y-2">
            {syncedConfirmations.map((c) => (
              <div
                key={c.reference_code}
                className="rounded-xl border border-[#E7DCC8] bg-white p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-[#24142F] text-sm">
                    {c.reference_code}
                  </span>
                  <span className="text-[#756B78] ml-2">
                    {c.event_name} · {c.zone_name}
                  </span>
                </div>
                <Link
                  href={`/status?ref=${encodeURIComponent(c.reference_code)}`}
                  className="rounded-lg bg-[#16866A] px-3 py-1 font-semibold text-white hover:bg-[#126d56]"
                >
                  Track Status
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );

  if (qrState.status === "missing") {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 space-y-6">
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-8 shadow-sm space-y-5">
          <div className="text-center space-y-2.5">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#24142F] text-[#F5A623] flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#16866A]/10 px-3 py-0.5 text-[11px] font-bold text-[#16866A]">
              No Account or Login Required
            </div>
            <h1 className="text-xl font-bold text-[#24142F]">
              Scan or Enter Event Zone QR
            </h1>
            <p className="text-sm text-[#756B78]">
              Safety reports are tied to a verified event QR code so coordinators
              know which venue and zone need help. Scan a venue QR with your
              phone camera, or paste the QR link/token below.
            </p>
          </div>

          <form onSubmit={handleOpenManualQr} className="space-y-3">
            <input
              type="text"
              value={manualQrInput}
              onChange={(e) => setManualQrInput(e.target.value)}
              placeholder="Paste event QR URL or signed token..."
              className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/50 px-3.5 py-2.5 text-sm text-[#191820] focus:border-[#D98216] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!manualQrInput.trim()}
              className="w-full rounded-xl bg-[#F5A623] px-4 py-2.5 text-sm font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50 transition-colors"
            >
              Verify Event QR &amp; Continue
            </button>
          </form>

          <div className="text-center text-xs text-[#756B78]">
            Already submitted a report?{" "}
            <Link
              href="/status"
              className="font-semibold text-[#D98216] hover:underline"
            >
              Check report status
            </Link>
          </div>
        </div>
        {offlineQueueSection}
      </div>
    );
  }

  if (qrState.status === "loading") {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
        <span>Verifying event QR code...</span>
      </div>
    );
  }

  if (qrState.status === "error") {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 space-y-6">
        <div className="rounded-2xl border border-[#E65C52]/40 bg-[#E65C52]/10 p-6 text-[#191820] space-y-3">
          <div className="flex items-center gap-2 font-bold text-[#24142F]">
            <AlertCircle className="w-5 h-5 text-[#E65C52]" />
            <span>Invalid or Unavailable QR Code</span>
          </div>
          <p className="text-sm text-[#191820]">{qrState.message}</p>
          <Link
            href="/report"
            className="inline-block text-sm font-bold text-[#D98216] underline"
          >
            Enter Another QR Link or Token
          </Link>
        </div>
        {offlineQueueSection}
      </div>
    );
  }

  if (confirmation) {
    return (
      <div className="max-w-xl mx-auto px-4 py-10 space-y-6">
        <div className="rounded-2xl border border-[#16866A]/40 bg-white p-8 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#16866A]/15 text-[#16866A] shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-[#24142F]">
                Report Received
              </h1>
              <p className="text-sm text-[#756B78]">
                {confirmation.event_name} · {confirmation.zone_name}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#FFF8ED] border border-[#E7DCC8] p-4 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#756B78]">
              Your Reference Code
            </div>
            <div className="text-2xl font-mono font-bold tracking-wider text-[#24142F]">
              {confirmation.reference_code}
            </div>
            <div className="text-xs text-[#756B78]">
              Received at:{" "}
              {new Date(confirmation.server_received_at).toLocaleString()} ·
              Status:{" "}
              <strong className="text-[#16866A]">
                {confirmation.public_status}
              </strong>
            </div>
          </div>

          <p className="text-xs text-[#756B78]">
            Save this reference code to check status updates. For immediate
            life-threatening emergencies in India, call{" "}
            <a href="tel:112" className="font-bold underline text-[#E65C52]">
              112
            </a>
            .
          </p>

          <div className="flex flex-wrap gap-3">
            <Link
              href={`/status?ref=${encodeURIComponent(confirmation.reference_code)}`}
              className="rounded-xl bg-[#F5A623] px-4 py-2.5 text-sm font-bold text-[#191820] hover:bg-[#D98216]"
            >
              Track Report Status
            </Link>
            <button
              type="button"
              onClick={() => {
                setConfirmation(null);
                setDescription("");
                setPhotoFiles([]);
                setConsentAcknowledged(false);
              }}
              className="rounded-xl border border-[#E7DCC8] bg-white px-4 py-2.5 text-sm font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
            >
              Submit Another Report
            </button>
          </div>
        </div>
        {offlineQueueSection}
      </div>
    );
  }

  const { event, preselected_zone_id, zones } = qrState.data;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      {/* Event Header + Connectivity Pill */}
      <div className="rounded-2xl bg-[#24142F] p-5 sm:p-6 text-[#FFF8ED] shadow-md border border-[#3B234A] flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#F5A623]">
            Verified Event Report · No Login Required
          </div>
          <h1 className="text-xl font-bold mt-1">{event.name}</h1>
          <p className="text-sm text-[#B9A5D8]">
            {event.venue} · {event.timezone}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            isOnline
              ? "bg-[#16866A]/20 border-[#16866A]/50 text-[#FFF8ED]"
              : "bg-[#F5A623]/20 border-[#F5A623]/60 text-[#F5A623]"
          }`}
        >
          {isOnline ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-[#16866A]" />
              <span>Online</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-[#F5A623]" />
              <span>Offline (Queue Mode)</span>
            </>
          )}
        </span>
      </div>

      {/* India 112 Reminder */}
      <div className="rounded-xl border-l-4 border-l-[#E65C52] border border-[#E7DCC8] bg-white p-4 text-sm text-[#191820] flex items-start gap-3 shadow-sm">
        <PhoneCall className="w-5 h-5 text-[#E65C52] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#E65C52]">
            Immediate Emergency? Call 112.
          </strong>{" "}
          This form notifies event safety coordinators, not emergency services.
        </div>
      </div>

      {offlineSavedBanner && (
        <div className="rounded-xl border border-[#D98216]/45 bg-[#F5A623]/15 p-4 text-sm text-[#191820] flex items-start gap-3">
          <CloudOff className="w-5 h-5 text-[#D98216] shrink-0 mt-0.5" />
          <div>
            <strong>Saved Offline (Pending Sync):</strong> {offlineSavedBanner}
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-5"
      >
        {submitError && (
          <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 px-4 py-3 text-sm text-[#191820] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#E65C52] mt-0.5 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Zone Selection (Preselected + Manual Correction) */}
        <div>
          <label className="block text-sm font-semibold text-[#24142F] mb-1">
            Venue Zone{" "}
            {preselected_zone_id && (
              <span className="text-xs font-normal text-[#D98216]">
                (Preselected from QR — change if you moved)
              </span>
            )}
          </label>
          <select
            required
            value={zoneId}
            onChange={(e) => setZoneId(e.target.value)}
            className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2.5 text-sm text-[#191820] focus:border-[#D98216] focus:outline-none"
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
          <label className="block text-sm font-semibold text-[#24142F] mb-1">
            Incident Category
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as IncidentCategory)}
            className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2.5 text-sm text-[#191820] focus:border-[#D98216] focus:outline-none"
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
            <label className="block text-sm font-semibold text-[#24142F]">
              What is happening?
            </label>
            <span className="text-xs text-[#756B78]">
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
            className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3.5 py-2.5 text-sm text-[#191820] focus:border-[#D98216] focus:outline-none"
          />
        </div>

        {/* Optional Multi-Photo Upload (up to 3) */}
        <div>
          <label className="block text-sm font-semibold text-[#24142F] mb-1">
            Optional Photographs (up to {MAX_PHOTOS}; JPEG, PNG, or WebP, max 5 MB each)
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label
              className={`inline-flex items-center gap-2 rounded-xl border border-[#E7DCC8] bg-[#FFF8ED] px-3.5 py-2 text-sm font-medium text-[#24142F] ${
                photoFiles.length >= MAX_PHOTOS
                  ? "opacity-50 cursor-not-allowed"
                  : "cursor-pointer hover:bg-[#F5EBD8]"
              }`}
            >
              <Camera className="w-4 h-4 text-[#D98216]" />
              <span>
                {photoFiles.length > 0
                  ? `Add Photo (${photoFiles.length}/${MAX_PHOTOS})`
                  : "Attach Photos"}
              </span>
              <input
                type="file"
                multiple
                disabled={photoFiles.length >= MAX_PHOTOS}
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>

            {photoFiles.map((file, idx) => (
              <div
                key={`${file.name}-${file.size}-${idx}`}
                className="inline-flex items-center gap-2 rounded-lg bg-[#24142F] px-3 py-1.5 text-xs font-medium text-[#FFF8ED]"
              >
                <span>
                  {file.name} ({Math.round(file.size / 1024)} KB)
                </span>
                <button
                  type="button"
                  onClick={() => removePhotoAt(idx)}
                  className="text-[#F5A623] hover:text-[#E65C52]"
                  aria-label={`Remove photo ${file.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          {photoError && (
            <p className="text-xs text-[#E65C52] mt-1">{photoError}</p>
          )}
        </div>

        {/* Anonymous & Consent */}
        <div className="space-y-3 rounded-xl bg-[#FFF8ED] border border-[#E7DCC8] p-4">
          <label className="flex items-start gap-2.5 text-sm text-[#191820] cursor-pointer">
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
              className="mt-1 rounded border-[#E7DCC8] accent-[#D98216]"
            />
            <span>
              <strong>Submit anonymously</strong> (no personal identity is
              collected or required).
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-[#191820] cursor-pointer">
            <input
              type="checkbox"
              required
              checked={consentAcknowledged}
              onChange={(e) => setConsentAcknowledged(e.target.checked)}
              className="mt-1 rounded border-[#E7DCC8] accent-[#D98216]"
            />
            <span>
              I understand this report is shared with event safety coordinators
              for response coordination, and that for immediate emergencies in
              India I should call <strong className="text-[#E65C52]">112</strong>.
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5A623] px-4 py-3 text-sm font-bold text-[#191820] shadow-sm hover:bg-[#D98216] disabled:opacity-50 transition-colors"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {isOnline ? "Submitting Report..." : "Saving Offline..."}
              </span>
            </>
          ) : isOnline ? (
            <>
              <Send className="w-4 h-4" />
              <span>Submit Safety Report</span>
            </>
          ) : (
            <>
              <CloudOff className="w-4 h-4" />
              <span>Save Report Offline (Auto-Sync Later)</span>
            </>
          )}
        </button>
      </form>

      {offlineQueueSection}
    </div>
  );
}

export default function ReportPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-[#756B78]">
          Loading reporting form...
        </div>
      }
    >
      <ReportFormInner />
    </Suspense>
  );
}
