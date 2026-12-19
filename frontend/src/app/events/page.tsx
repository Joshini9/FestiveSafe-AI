"use client";

import {
  AlertCircle,
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import {
  createEvent,
  createZone,
  generateQr,
  listEvents,
  listZones,
  toggleZoneActive,
  updateEventStatus,
} from "@/lib/api";
import { RequireAuth, useAuth } from "@/lib/auth";
import {
  ZONE_TYPES,
  type EventRecord,
  type GeneratedQrResponse,
  type ZoneRecord,
  type ZoneType,
} from "@/lib/types";

export default function EventsPage() {
  return (
    <RequireAuth allowedRoles={["EVENT_ADMIN"]}>
      <EventsPageInner />
    </RequireAuth>
  );
}

function EventsPageInner() {
  const { refreshSession } = useAuth();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingZones, setLoadingZones] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Event creation state
  const [eventName, setEventName] = useState("");
  const [eventVenue, setEventVenue] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [creatingEvent, setCreatingEvent] = useState(false);

  // Zone creation state
  const [zoneName, setZoneName] = useState("");
  const [zoneDesc, setZoneDesc] = useState("");
  const [zoneType, setZoneType] = useState<ZoneType>("STANDARD");
  const [creatingZone, setCreatingZone] = useState(false);

  // QR generation state
  const [qrResult, setQrResult] = useState<GeneratedQrResponse | null>(null);
  const [qrSvg, setQrSvg] = useState<string>("");
  const [qrZoneLabel, setQrZoneLabel] = useState<string>("");
  const [generatingQr, setGeneratingQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchEvents = useCallback(async () => {
    setLoadingEvents(true);
    setError(null);
    try {
      const list = await listEvents();
      setEvents(list);
      setSelectedEventId((prev) => {
        if (prev && list.some((e) => e.event_id === prev)) return prev;
        return list[0]?.event_id ?? "";
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load events");
    } finally {
      setLoadingEvents(false);
    }
  }, []);

  const fetchZones = useCallback(async (eventId: string) => {
    if (!eventId) {
      setZones([]);
      return;
    }
    setLoadingZones(true);
    setError(null);
    try {
      const list = await listZones(eventId);
      setZones(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load zones");
    } finally {
      setLoadingZones(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  useEffect(() => {
    if (selectedEventId) {
      fetchZones(selectedEventId);
      setQrResult(null);
      setQrSvg("");
    }
  }, [selectedEventId, fetchZones]);

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setCreatingEvent(true);
    setError(null);
    try {
      const now = new Date();
      const end = new Date(now.getTime() + 12 * 3600 * 1000);
      const created = await createEvent({
        name: eventName,
        venue: eventVenue,
        description: eventDesc || "Public safety coordinated event",
        start_at: now.toISOString(),
        end_at: end.toISOString(),
        timezone: "Asia/Kolkata",
        status: "ACTIVE",
      });
      setEventName("");
      setEventVenue("");
      setEventDesc("");
      await refreshSession();
      await fetchEvents();
      setSelectedEventId(created.event_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create event");
    } finally {
      setCreatingEvent(false);
    }
  }

  async function handleCreateZone(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId) return;
    setCreatingZone(true);
    setError(null);
    try {
      await createZone(selectedEventId, {
        name: zoneName,
        description: zoneDesc,
        zone_type: zoneType,
        is_active: true,
      });
      setZoneName("");
      setZoneDesc("");
      setZoneType("STANDARD");
      await fetchZones(selectedEventId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create zone");
    } finally {
      setCreatingZone(false);
    }
  }

  async function handleToggleZone(zone: ZoneRecord) {
    setError(null);
    try {
      await toggleZoneActive(zone.event_id, zone.zone_id, !zone.is_active);
      await fetchZones(zone.event_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update zone");
    }
  }

  async function handleGenerateQr(zone?: ZoneRecord) {
    if (!selectedEventId) return;
    setGeneratingQr(true);
    setError(null);
    try {
      const res = await generateQr(selectedEventId, zone?.zone_id);
      const svg = await QRCode.toString(res.report_url, {
        type: "svg",
        margin: 2,
        width: 220,
      });
      setQrResult(res);
      setQrSvg(svg);
      setQrZoneLabel(zone ? zone.name : "Event-Wide (No Zone Preselected)");
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate QR");
    } finally {
      setGeneratingQr(false);
    }
  }

  async function handleCopyUrl() {
    if (!qrResult) return;
    await navigator.clipboard.writeText(qrResult.report_url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const selectedEvent = events.find((e) => e.event_id === selectedEventId) ?? null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Events, Zones &amp; QR Generation
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Create events, configure venue zones, and generate signed QR codes
            for attendee reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchEvents}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Events List & Create Event */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <h2 className="font-semibold text-slate-900">Events</h2>
            {loadingEvents ? (
              <p className="text-sm text-slate-500">Loading events...</p>
            ) : events.length === 0 ? (
              <p className="text-sm text-slate-500">
                No events yet. Create one below.
              </p>
            ) : (
              <div className="space-y-2">
                {events.map((evt) => {
                  const selected = evt.event_id === selectedEventId;
                  return (
                    <div
                      key={evt.event_id}
                      onClick={() => setSelectedEventId(evt.event_id)}
                      className={`cursor-pointer rounded-lg border p-3.5 transition-colors ${
                        selected
                          ? "border-indigo-600 bg-indigo-50/50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 text-sm">
                          {evt.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                            evt.status === "ACTIVE"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {evt.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{evt.venue}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2 mb-4">
              <CalendarPlus className="w-4 h-4 text-indigo-600" />
              <span>Create Synthetic Event</span>
            </h2>
            <form onSubmit={handleCreateEvent} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Event Name
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={120}
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  placeholder="e.g., Monsoon Music & Lantern Fair"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Venue
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={200}
                  value={eventVenue}
                  onChange={(e) => setEventVenue(e.target.value)}
                  placeholder="e.g., Pragati Maidan, New Delhi"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={1000}
                  value={eventDesc}
                  onChange={(e) => setEventDesc(e.target.value)}
                  placeholder="Brief event overview"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={creatingEvent}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {creatingEvent ? "Creating Event..." : "Create Event"}
              </button>
            </form>
          </section>
        </div>

        {/* Right: Zones & QR Generator */}
        <div className="lg:col-span-7 space-y-6">
          {!selectedEvent ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Select or create an event to manage zones and generate QR codes.
            </div>
          ) : (
            <>
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="font-semibold text-slate-900">
                      {selectedEvent.name} — Zones
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Timezone: {selectedEvent.timezone} · ID:{" "}
                      <code>{selectedEvent.event_id}</code>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateEventStatus(
                          selectedEvent.event_id,
                          selectedEvent.status === "ACTIVE" ? "DRAFT" : "ACTIVE"
                        ).then(fetchEvents)
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Set{" "}
                      {selectedEvent.status === "ACTIVE" ? "DRAFT" : "ACTIVE"}
                    </button>
                    <button
                      type="button"
                      disabled={generatingQr}
                      onClick={() => handleGenerateQr()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Event-Wide QR</span>
                    </button>
                  </div>
                </div>

                {loadingZones ? (
                  <p className="text-sm text-slate-500">Loading zones...</p>
                ) : zones.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No zones configured for this event yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {zones.map((zone) => (
                      <div
                        key={zone.zone_id}
                        className="py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-indigo-600" />
                            <span className="font-medium text-sm text-slate-900">
                              {zone.name}
                            </span>
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                              {zone.zone_type}
                            </span>
                            {!zone.is_active && (
                              <span className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                                Inactive
                              </span>
                            )}
                          </div>
                          {zone.description && (
                            <p className="text-xs text-slate-500 mt-0.5 ml-6">
                              {zone.description}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleZone(zone)}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {zone.is_active ? "Deactivate" : "Activate"}
                          </button>
                          <button
                            type="button"
                            disabled={!zone.is_active || generatingQr}
                            onClick={() => handleGenerateQr(zone)}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Generate QR</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add Zone Form */}
                <form
                  onSubmit={handleCreateZone}
                  className="pt-4 border-t border-slate-100 grid gap-3 sm:grid-cols-3"
                >
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    placeholder="New zone name"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    maxLength={500}
                    value={zoneDesc}
                    onChange={(e) => setZoneDesc(e.target.value)}
                    placeholder="Description (optional)"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <select
                      value={zoneType}
                      onChange={(e) => setZoneType(e.target.value as ZoneType)}
                      className="flex-1 rounded-lg border border-slate-300 px-2 py-2 text-sm bg-white focus:border-indigo-500 focus:outline-none"
                    >
                      {ZONE_TYPES.map((zt) => (
                        <option key={zt} value={zt}>
                          {zt}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={creatingZone}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add</span>
                    </button>
                  </div>
                </form>
              </section>

              {/* Generated QR Output */}
              {qrResult && (
                <section className="rounded-xl border border-indigo-200 bg-white p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row gap-6 items-center">
                    <div
                      className="shrink-0 rounded-xl border border-slate-200 bg-white p-2"
                      dangerouslySetInnerHTML={{ __html: qrSvg }}
                    />
                    <div className="flex-1 space-y-3 min-w-0">
                      <div>
                        <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                          Signed Zone QR Code
                        </span>
                        <h3 className="text-lg font-bold text-slate-900">
                          {qrZoneLabel}
                        </h3>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-xs font-mono text-slate-700 break-all">
                        {qrResult.report_url}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleCopyUrl}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Report Link</span>
                            </>
                          )}
                        </button>
                        <Link
                          href={`/report?qr=${encodeURIComponent(qrResult.token)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Attendee Report Page</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
