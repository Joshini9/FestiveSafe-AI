"use client";

import {
  AlertCircle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MapPin,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import {
  createEvent,
  createResponder,
  createZone,
  generateQr,
  grantEventMember,
  listEventMembers,
  listEvents,
  listResponders,
  listZones,
  toggleZoneActive,
  updateEvent,
  updateResponderStatus,
  updateZone,
} from "@/lib/api";
import { RequireAuth, useAuth } from "@/lib/auth";
import {
  EVENT_STATUSES,
  RESPONDER_STATUSES,
  ZONE_TYPES,
  type EventMemberOption,
  type EventRecord,
  type EventStatus,
  type GeneratedQrResponse,
  type ResponderRecord,
  type ResponderStatus,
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
  const { user, refreshSession } = useAuth();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [responders, setResponders] = useState<ResponderRecord[]>([]);
  const [members, setMembers] = useState<EventMemberOption[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [loadingZones, setLoadingZones] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Event creation state
  const [eventName, setEventName] = useState("");
  const [eventVenue, setEventVenue] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [eventTimezone, setEventTimezone] = useState("Asia/Kolkata");
  const [creatingEvent, setCreatingEvent] = useState(false);

  // Event edit state
  const [editingEvent, setEditingEvent] = useState(false);
  const [editEvtName, setEditEvtName] = useState("");
  const [editEvtVenue, setEditEvtVenue] = useState("");
  const [editEvtDesc, setEditEvtDesc] = useState("");
  const [editEvtTz, setEditEvtTz] = useState("Asia/Kolkata");
  const [editEvtStatus, setEditEvtStatus] = useState<EventStatus>("ACTIVE");

  // Zone creation & edit state
  const [zoneName, setZoneName] = useState("");
  const [zoneDesc, setZoneDesc] = useState("");
  const [zoneType, setZoneType] = useState<ZoneType>("STANDARD");
  const [zonePosX, setZonePosX] = useState<string>("");
  const [zonePosY, setZonePosY] = useState<string>("");
  const [creatingZone, setCreatingZone] = useState(false);
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [editZoneName, setEditZoneName] = useState("");
  const [editZoneDesc, setEditZoneDesc] = useState("");
  const [editZoneType, setEditZoneType] = useState<ZoneType>("STANDARD");
  const [editZonePosX, setEditZonePosX] = useState<string>("");
  const [editZonePosY, setEditZonePosY] = useState<string>("");

  // Responder creation state
  const [respName, setRespName] = useState("");
  const [respContact, setRespContact] = useState("");
  const [respStatus, setRespStatus] = useState<ResponderStatus>("AVAILABLE");
  const [savingResponder, setSavingResponder] = useState(false);

  // QR generation state
  const [qrResult, setQrResult] = useState<GeneratedQrResponse | null>(null);
  const [qrSvg, setQrSvg] = useState<string>("");
  const [qrPngUrl, setQrPngUrl] = useState<string>("");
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

  const fetchZonesAndResponders = useCallback(
    async (eventId: string) => {
      if (!eventId) {
        setZones([]);
        setResponders([]);
        setMembers([]);
        return;
      }
      setLoadingZones(true);
      setError(null);
      try {
        const [zoneList, responderList, memberList] = await Promise.all([
          listZones(eventId),
          listResponders(eventId),
          user?.auth_mode === "local_dev"
            ? listEventMembers(eventId).catch(() => [])
            : Promise.resolve([]),
        ]);
        setZones(zoneList);
        setResponders(responderList);
        setMembers(memberList);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load event details"
        );
      } finally {
        setLoadingZones(false);
      }
    },
    [user?.auth_mode]
  );

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  useEffect(() => {
    if (selectedEventId) {
      fetchZonesAndResponders(selectedEventId);
      setQrResult(null);
      setQrSvg("");
      setQrPngUrl("");
      setEditingEvent(false);
      setEditingZoneId(null);
    }
  }, [selectedEventId, fetchZonesAndResponders]);

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setCreatingEvent(true);
    setError(null);
    setSuccess(null);
    try {
      const now = new Date();
      const end = new Date(now.getTime() + 12 * 3600 * 1000);
      const created = await createEvent({
        name: eventName,
        venue: eventVenue,
        description: eventDesc || "Public safety coordinated event",
        start_at: now.toISOString(),
        end_at: end.toISOString(),
        timezone: eventTimezone || "Asia/Kolkata",
        status: "ACTIVE",
      });
      setEventName("");
      setEventVenue("");
      setEventDesc("");
      await refreshSession();
      await fetchEvents();
      setSelectedEventId(created.event_id);
      setSuccess(`Event "${created.name}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create event");
    } finally {
      setCreatingEvent(false);
    }
  }

  function startEditEvent(evt: EventRecord) {
    setEditEvtName(evt.name);
    setEditEvtVenue(evt.venue);
    setEditEvtDesc(evt.description);
    setEditEvtTz(evt.timezone);
    setEditEvtStatus(evt.status);
    setEditingEvent(true);
  }

  async function handleSaveEventEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId) return;
    setError(null);
    setSuccess(null);
    try {
      await updateEvent(selectedEventId, {
        name: editEvtName,
        venue: editEvtVenue,
        description: editEvtDesc,
        timezone: editEvtTz,
        status: editEvtStatus,
      });
      setEditingEvent(false);
      await fetchEvents();
      setSuccess("Event details updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update event");
    }
  }

  function parseMapPosition(
    rawX: string,
    rawY: string
  ): { x: number; y: number } | undefined {
    const tx = rawX.trim();
    const ty = rawY.trim();
    if (!tx && !ty) return undefined;
    const x = Number(tx);
    const y = Number(ty);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      x > 100 ||
      y < 0 ||
      y > 100
    ) {
      throw new Error("Map coordinates X and Y must both be numbers between 0 and 100.");
    }
    return { x: Math.round(x), y: Math.round(y) };
  }

  async function handleCreateZone(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId) return;
    setCreatingZone(true);
    setError(null);
    setSuccess(null);
    try {
      const mapPosition = parseMapPosition(zonePosX, zonePosY);
      await createZone(selectedEventId, {
        name: zoneName,
        description: zoneDesc,
        zone_type: zoneType,
        ...(mapPosition ? { map_position: mapPosition } : {}),
        is_active: true,
      });
      setZoneName("");
      setZoneDesc("");
      setZoneType("STANDARD");
      setZonePosX("");
      setZonePosY("");
      await fetchZonesAndResponders(selectedEventId);
      setSuccess("Zone added.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create zone");
    } finally {
      setCreatingZone(false);
    }
  }

  function startEditZone(zone: ZoneRecord) {
    setEditingZoneId(zone.zone_id);
    setEditZoneName(zone.name);
    setEditZoneDesc(zone.description);
    setEditZoneType(zone.zone_type);
    setEditZonePosX(
      zone.map_position ? String(zone.map_position.x) : ""
    );
    setEditZonePosY(
      zone.map_position ? String(zone.map_position.y) : ""
    );
  }

  async function handleSaveZoneEdit(zoneId: string) {
    if (!selectedEventId) return;
    setError(null);
    setSuccess(null);
    try {
      const mapPosition = parseMapPosition(editZonePosX, editZonePosY);
      await updateZone(selectedEventId, zoneId, {
        name: editZoneName,
        description: editZoneDesc,
        zone_type: editZoneType,
        ...(mapPosition ? { map_position: mapPosition } : {}),
      });
      setEditingZoneId(null);
      await fetchZonesAndResponders(selectedEventId);
      setSuccess("Zone updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update zone");
    }
  }

  async function handleToggleZone(zone: ZoneRecord) {
    setError(null);
    setSuccess(null);
    try {
      await toggleZoneActive(zone.event_id, zone.zone_id, !zone.is_active);
      await fetchZonesAndResponders(zone.event_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update zone");
    }
  }

  async function handleCreateResponder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId) return;
    setSavingResponder(true);
    setError(null);
    setSuccess(null);
    try {
      await createResponder(selectedEventId, {
        name: respName,
        contact: respContact,
        status: respStatus,
      });
      setRespName("");
      setRespContact("");
      setRespStatus("AVAILABLE");
      await fetchZonesAndResponders(selectedEventId);
      setSuccess("Responder added to event.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add responder");
    } finally {
      setSavingResponder(false);
    }
  }

  async function handleUpdateResponderStatus(
    responderId: string,
    status: ResponderStatus
  ) {
    setError(null);
    setSuccess(null);
    try {
      await updateResponderStatus(responderId, status);
      await fetchZonesAndResponders(selectedEventId);
      setSuccess(`Responder availability set to ${status}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update responder status"
      );
    }
  }

  async function handleGrantMember(userId: string) {
    if (!selectedEventId) return;
    setError(null);
    setSuccess(null);
    try {
      await grantEventMember(selectedEventId, userId);
      await fetchZonesAndResponders(selectedEventId);
      setSuccess("Event access granted to team member.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to grant access");
    }
  }

  async function handleGenerateQr(zone?: ZoneRecord) {
    if (!selectedEventId) return;
    setGeneratingQr(true);
    setError(null);
    try {
      const res = await generateQr(selectedEventId, zone?.zone_id);
      const [svg, pngDataUrl] = await Promise.all([
        QRCode.toString(res.report_url, {
          type: "svg",
          margin: 2,
          width: 220,
        }),
        QRCode.toDataURL(res.report_url, {
          margin: 2,
          width: 480,
        }),
      ]);
      setQrResult(res);
      setQrSvg(svg);
      setQrPngUrl(pngDataUrl);
      setQrZoneLabel(zone ? zone.name : "Event-Wide (No Zone Preselected)");
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate QR");
    } finally {
      setGeneratingQr(false);
    }
  }

  function handleDownloadSvg() {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `festivesafe-qr-${selectedEventId}${qrResult?.zone_id ? `-${qrResult.zone_id}` : ""}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadPng() {
    if (!qrPngUrl) return;
    const a = document.createElement("a");
    a.href = qrPngUrl;
    a.download = `festivesafe-qr-${selectedEventId}${qrResult?.zone_id ? `-${qrResult.zone_id}` : ""}.png`;
    a.click();
  }

  function handlePrintQr() {
    if (!qrSvg || !selectedEvent || !qrResult) return;
    const win = window.open("", "_blank", "width=600,height=700");
    if (!win) return;
    win.document.write(`<!doctype html><html><head><title>FestiveSafe QR — ${qrZoneLabel}</title><style>body{font-family:system-ui,sans-serif;text-align:center;padding:32px;color:#0f172a} .box{border:2px solid #cbd5e1;border-radius:16px;padding:28px;max-width:440px;margin:0 auto} .sos{background:#fffbeb;border:1px solid #fcd34d;padding:10px;border-radius:8px;margin-top:16px;font-size:13px}</style></head><body><div class="box"><h2>${selectedEvent.name}</h2><h3>${qrZoneLabel}</h3><div>${qrSvg}</div><p>Scan to report a safety incident in this zone.</p><div class="sos"><strong>Immediate Emergency in India? Call 112 directly.</strong></div></div><script>window.onload=function(){window.print();}</script></body></html>`);
    win.document.close();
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
      <div className="rounded-2xl bg-[#24142F] p-6 text-[#FFF8ED] shadow-md border border-[#3B234A] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            Events, Zones &amp; QR Generation
          </h1>
          <p className="text-sm text-[#B9A5D8] mt-1">
            Create events, configure venue zones &amp; map coordinates, and
            generate signed QR codes for public attendee reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchEvents}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#B9A5D8]/35 bg-[#321D40] px-3.5 py-2 text-xs font-semibold text-[#FFF8ED] hover:bg-[#3F2650]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 px-4 py-3 text-sm text-[#191820] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-[#E65C52] mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-[#16866A]/40 bg-[#16866A]/10 px-4 py-3 text-sm text-[#191820] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#16866A] mt-0.5 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Events List & Create Event */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-4">
            <h2 className="font-bold text-[#24142F]">Events</h2>
            {loadingEvents ? (
              <p className="text-sm text-[#756B78]">Loading events...</p>
            ) : events.length === 0 ? (
              <p className="text-sm text-[#756B78]">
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
                      className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                        selected
                          ? "border-[#D98216] bg-[#FFF8ED]"
                          : "border-[#E7DCC8] hover:bg-[#FFF8ED]/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#24142F] text-sm">
                          {evt.name}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            evt.status === "ACTIVE"
                              ? "bg-[#16866A]/15 text-[#16866A]"
                              : "bg-[#24142F]/10 text-[#756B78]"
                          }`}
                        >
                          {evt.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#756B78] mt-1">{evt.venue}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm">
            <h2 className="font-bold text-[#24142F] flex items-center gap-2 mb-4">
              <CalendarPlus className="w-4 h-4 text-[#D98216]" />
              <span>Create Event</span>
            </h2>
            <form onSubmit={handleCreateEvent} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#24142F] mb-1">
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
                  className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#24142F] mb-1">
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
                  className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#24142F] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={1000}
                  value={eventDesc}
                  onChange={(e) => setEventDesc(e.target.value)}
                  placeholder="Brief event overview"
                  className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#24142F] mb-1">
                  Timezone
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={64}
                  value={eventTimezone}
                  onChange={(e) => setEventTimezone(e.target.value)}
                  placeholder="Asia/Kolkata"
                  className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={creatingEvent}
                className="w-full rounded-xl bg-[#F5A623] px-4 py-2.5 text-sm font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50 transition-colors"
              >
                {creatingEvent ? "Creating Event..." : "Create Event"}
              </button>
            </form>
          </section>
        </div>

        {/* Right: Zones & QR Generator */}
        <div className="lg:col-span-7 space-y-6">
          {!selectedEvent ? (
            <div className="rounded-2xl border border-[#E7DCC8] bg-white p-8 text-center text-sm text-[#756B78]">
              Select or create an event to manage zones and generate QR codes.
            </div>
          ) : (
            <>
              <section className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7DCC8] pb-4">
                  <div>
                    <h2 className="font-bold text-[#24142F]">
                      {selectedEvent.name} — Zones
                    </h2>
                    <p className="text-xs text-[#756B78] mt-0.5">
                      Venue: {selectedEvent.venue} · Timezone:{" "}
                      {selectedEvent.timezone} · ID:{" "}
                      <code>{selectedEvent.event_id}</code>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        editingEvent
                          ? setEditingEvent(false)
                          : startEditEvent(selectedEvent)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E7DCC8] bg-[#FFF8ED] px-2.5 py-1.5 text-xs font-semibold text-[#24142F] hover:bg-[#F5EBD8]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{editingEvent ? "Cancel Edit" : "Edit Event"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={generatingQr}
                      onClick={() => handleGenerateQr()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#24142F] px-3 py-1.5 text-xs font-semibold text-[#F5A623] hover:bg-[#382148] disabled:opacity-50"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Event-Wide QR</span>
                    </button>
                  </div>
                </div>

                {editingEvent && (
                  <form
                    onSubmit={handleSaveEventEdit}
                    className="rounded-xl border border-[#D98216]/40 bg-[#FFF8ED] p-4 space-y-3"
                  >
                    <div className="text-xs font-bold text-[#24142F]">
                      Edit Event Details &amp; Status
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={120}
                        value={editEvtName}
                        onChange={(e) => setEditEvtName(e.target.value)}
                        placeholder="Event name"
                        className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={200}
                        value={editEvtVenue}
                        onChange={(e) => setEditEvtVenue(e.target.value)}
                        placeholder="Venue"
                        className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        required
                        value={editEvtTz}
                        onChange={(e) => setEditEvtTz(e.target.value)}
                        placeholder="Timezone"
                        className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs"
                      />
                      <select
                        value={editEvtStatus}
                        onChange={(e) =>
                          setEditEvtStatus(e.target.value as EventStatus)
                        }
                        className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs"
                      >
                        {EVENT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      rows={2}
                      required
                      value={editEvtDesc}
                      onChange={(e) => setEditEvtDesc(e.target.value)}
                      placeholder="Description"
                      className="w-full rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingEvent(false)}
                        className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs font-medium text-[#756B78]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-[#F5A623] px-3 py-1.5 text-xs font-bold text-[#191820] hover:bg-[#D98216]"
                      >
                        Save Event
                      </button>
                    </div>
                  </form>
                )}

                {loadingZones ? (
                  <p className="text-sm text-[#756B78]">Loading zones...</p>
                ) : zones.length === 0 ? (
                  <p className="text-sm text-[#756B78]">
                    No zones configured for this event yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E7DCC8]">
                    {zones.map((zone) => (
                      <div key={zone.zone_id} className="py-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <MapPin className="w-4 h-4 text-[#D98216]" />
                              <span className="font-semibold text-sm text-[#24142F]">
                                {zone.name}
                              </span>
                              <span className="rounded bg-[#24142F]/10 px-2 py-0.5 text-[11px] font-semibold text-[#24142F]">
                                {zone.zone_type}
                              </span>
                              {!zone.is_active && (
                                <span className="rounded bg-[#E65C52]/15 px-2 py-0.5 text-[11px] font-semibold text-[#E65C52]">
                                  Inactive
                                </span>
                              )}
                            </div>
                            {zone.description && (
                              <p className="text-xs text-[#756B78] mt-0.5 ml-6">
                                {zone.description}
                                {zone.map_position
                                  ? ` · Map: (${zone.map_position.x}%, ${zone.map_position.y}%)`
                                  : ""}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                editingZoneId === zone.zone_id
                                  ? setEditingZoneId(null)
                                  : startEditZone(zone)
                              }
                              className="rounded-lg border border-[#E7DCC8] px-2.5 py-1.5 text-xs font-medium text-[#24142F] hover:bg-[#FFF8ED]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleZone(zone)}
                              className="rounded-lg border border-[#E7DCC8] px-2.5 py-1.5 text-xs font-medium text-[#24142F] hover:bg-[#FFF8ED]"
                            >
                              {zone.is_active ? "Deactivate" : "Activate"}
                            </button>
                            <button
                              type="button"
                              disabled={!zone.is_active || generatingQr}
                              onClick={() => handleGenerateQr(zone)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#F5A623] px-2.5 py-1.5 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-40"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              <span>Generate QR</span>
                            </button>
                          </div>
                        </div>

                        {editingZoneId === zone.zone_id && (
                          <div className="ml-6 rounded-xl border border-[#E7DCC8] bg-[#FFF8ED] p-3 space-y-2">
                            <div className="grid gap-2 sm:grid-cols-3">
                              <input
                                type="text"
                                value={editZoneName}
                                onChange={(e) => setEditZoneName(e.target.value)}
                                placeholder="Zone name"
                                className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1 text-xs"
                              />
                              <input
                                type="text"
                                value={editZoneDesc}
                                onChange={(e) => setEditZoneDesc(e.target.value)}
                                placeholder="Description"
                                className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1 text-xs"
                              />
                              <select
                                value={editZoneType}
                                onChange={(e) =>
                                  setEditZoneType(e.target.value as ZoneType)
                                }
                                className="rounded-lg border border-[#E7DCC8] bg-white px-2 py-1 text-xs"
                              >
                                {ZONE_TYPES.map((zt) => (
                                  <option key={zt} value={zt}>
                                    {zt}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <label className="text-[11px] text-[#756B78] flex items-center gap-1">
                                <span>Map X% (0–100):</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={editZonePosX}
                                  onChange={(e) => setEditZonePosX(e.target.value)}
                                  placeholder="e.g. 50"
                                  className="w-16 rounded border border-[#E7DCC8] bg-white px-2 py-1 text-xs"
                                />
                              </label>
                              <label className="text-[11px] text-[#756B78] flex items-center gap-1">
                                <span>Map Y% (0–100):</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={editZonePosY}
                                  onChange={(e) => setEditZonePosY(e.target.value)}
                                  placeholder="e.g. 40"
                                  className="w-16 rounded border border-[#E7DCC8] bg-white px-2 py-1 text-xs"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => handleSaveZoneEdit(zone.zone_id)}
                                className="ml-auto rounded-lg bg-[#F5A623] px-3 py-1 text-xs font-bold text-[#191820] hover:bg-[#D98216]"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Add Zone Form */}
                <form
                  onSubmit={handleCreateZone}
                  className="pt-4 border-t border-[#E7DCC8] space-y-2.5"
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={100}
                      value={zoneName}
                      onChange={(e) => setZoneName(e.target.value)}
                      placeholder="New zone name"
                      className="rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                    />
                    <input
                      type="text"
                      maxLength={500}
                      value={zoneDesc}
                      onChange={(e) => setZoneDesc(e.target.value)}
                      placeholder="Description (optional)"
                      className="rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <select
                        value={zoneType}
                        onChange={(e) => setZoneType(e.target.value as ZoneType)}
                        className="flex-1 rounded-xl border border-[#E7DCC8] px-2 py-2 text-sm bg-white focus:border-[#D98216] focus:outline-none"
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
                        className="inline-flex items-center gap-1 rounded-xl bg-[#F5A623] px-3 py-2 text-sm font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#756B78]">
                    <span>Optional Map Coordinates (0–100%):</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={zonePosX}
                      onChange={(e) => setZonePosX(e.target.value)}
                      placeholder="X%"
                      className="w-20 rounded-lg border border-[#E7DCC8] px-2.5 py-1 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={zonePosY}
                      onChange={(e) => setZonePosY(e.target.value)}
                      placeholder="Y%"
                      className="w-20 rounded-lg border border-[#E7DCC8] px-2.5 py-1 text-xs"
                    />
                  </div>
                </form>
              </section>

              {/* Generated QR Output */}
              {qrResult && (
                <section className="rounded-2xl border-2 border-[#F5A623]/60 bg-white p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row gap-6 items-center">
                    <div
                      className="shrink-0 rounded-xl border border-[#E7DCC8] bg-white p-2"
                      dangerouslySetInnerHTML={{ __html: qrSvg }}
                    />
                    <div className="flex-1 space-y-3 min-w-0">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-[#D98216]">
                          Signed Zone QR Code (Public Attendee Link)
                        </span>
                        <h3 className="text-lg font-bold text-[#24142F]">
                          {qrZoneLabel}
                        </h3>
                      </div>
                      <div className="rounded-xl bg-[#FFF8ED] border border-[#E7DCC8] p-2.5 text-xs font-mono text-[#24142F] break-all">
                        {qrResult.report_url}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleCopyUrl}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7DCC8] bg-white px-3 py-2 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#16866A]" />
                              <span>Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadPng}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7DCC8] bg-white px-3 py-2 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download PNG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadSvg}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7DCC8] bg-white px-3 py-2 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download SVG</span>
                        </button>
                        <button
                          type="button"
                          onClick={handlePrintQr}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7DCC8] bg-white px-3 py-2 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Print Poster</span>
                        </button>
                        <Link
                          href={`/report?qr=${encodeURIComponent(qrResult.token)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5A623] px-3 py-2 text-xs font-bold text-[#191820] hover:bg-[#D98216]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Attendee Report</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* Event Responders Management */}
              <section className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-[#E7DCC8] pb-3">
                  <h2 className="font-bold text-[#24142F] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#D98216]" />
                    <span>Event Responders ({responders.length})</span>
                  </h2>
                  <span className="text-xs font-medium text-[#16866A]">
                    {responders.filter((r) => r.status === "AVAILABLE").length}{" "}
                    available
                  </span>
                </div>

                {responders.length === 0 ? (
                  <p className="text-sm text-[#756B78]">
                    No responders configured for this event yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E7DCC8]">
                    {responders.map((r) => (
                      <div
                        key={r.responder_id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-semibold text-[#24142F]">
                            {r.name}
                          </div>
                          <div className="text-xs text-[#756B78]">
                            {r.contact} · ID: <code>{r.responder_id}</code>
                          </div>
                        </div>
                        <select
                          aria-label={`Availability for ${r.name}`}
                          value={r.status}
                          disabled={Boolean(r.active_assignment_id)}
                          onChange={(e) =>
                            handleUpdateResponderStatus(
                              r.responder_id,
                              e.target.value as ResponderStatus
                            )
                          }
                          className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#24142F] disabled:opacity-60"
                        >
                          {RESPONDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleCreateResponder}
                  className="pt-3 border-t border-[#E7DCC8] grid gap-2 sm:grid-cols-4"
                >
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={respName}
                    onChange={(e) => setRespName(e.target.value)}
                    placeholder="Responder name"
                    className="rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={respContact}
                    onChange={(e) => setRespContact(e.target.value)}
                    placeholder="Radio / phone contact"
                    className="rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs"
                  />
                  <select
                    value={respStatus}
                    onChange={(e) =>
                      setRespStatus(e.target.value as ResponderStatus)
                    }
                    className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1.5 text-xs"
                  >
                    {RESPONDER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={savingResponder}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#F5A623] px-3 py-1.5 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add Responder</span>
                  </button>
                </form>
              </section>

              {/* Local Dev Team Access Management */}
              {members.length > 0 && (
                <section className="rounded-2xl border border-[#E7DCC8] bg-white p-5 shadow-sm space-y-3">
                  <h2 className="font-bold text-[#24142F] text-sm">
                    Event Team Access (Local Dev)
                  </h2>
                  <div className="divide-y divide-[#E7DCC8]">
                    {members.map((m) => (
                      <div
                        key={m.user_id}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[#24142F]">
                            {m.display_name}
                          </span>{" "}
                          <span className="text-[#756B78]">({m.role})</span>
                        </div>
                        {m.has_access ? (
                          <span className="rounded-full bg-[#16866A]/15 border border-[#16866A]/35 px-2.5 py-0.5 text-[11px] font-bold text-[#16866A]">
                            Assigned
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleGrantMember(m.user_id)}
                            className="rounded-lg border border-[#D98216]/50 bg-[#FFF8ED] px-2.5 py-1 text-[11px] font-bold text-[#24142F] hover:bg-[#F5A623]/20"
                          >
                            Grant Access
                          </button>
                        )}
                      </div>
                    ))}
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
