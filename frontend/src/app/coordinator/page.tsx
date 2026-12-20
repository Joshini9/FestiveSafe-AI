"use client";

import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Filter,
  GitMerge,
  History,
  Loader2,
  Map as MapIcon,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  addCoordinatorNote,
  assignIncident,
  createResponder,
  getIncidentDetail,
  getLocalMediaPreviewUrl,
  linkOrSeparateIncident,
  listEvents,
  listEventAuditHistory,
  listIncidents,
  listResponders,
  listZones,
  retryAiAnalysis,
  reviewAiAnalysis,
  reviewAssignmentCompletion,
  transitionIncidentStatus,
  updateIncidentPriority,
} from "@/lib/api";
import { VenueZoneMap } from "@/components/VenueZoneMap";
import { RequireAuth, useAuth } from "@/lib/auth";
import {
  ACTOR_ROLES,
  CATEGORY_LABELS,
  INCIDENT_CATEGORIES,
  INCIDENT_STATUSES,
  PRIORITIES,
  type ActorRole,
  type EventRecord,
  type IncidentCategory,
  type IncidentDetail,
  type IncidentHistoryRecord,
  type IncidentLinkAction,
  type IncidentListItem,
  type IncidentStatus,
  type Priority,
  type ResponderRecord,
  type ZoneRecord,
} from "@/lib/types";

const STATUS_BADGE: Record<IncidentStatus, string> = {
  RECEIVED: "bg-[#24142F]/10 text-[#24142F] border-[#24142F]/20",
  UNDER_REVIEW: "bg-[#F5A623]/20 text-[#24142F] border-[#D98216]/40",
  VERIFIED: "bg-[#24142F] text-[#F5A623] border-[#24142F]",
  ASSIGNED: "bg-[#B9A5D8]/30 text-[#24142F] border-[#B9A5D8]",
  IN_PROGRESS: "bg-[#D98216] text-white border-[#D98216]",
  RESOLVED: "bg-[#16866A] text-white border-[#16866A]",
  REJECTED: "bg-[#E65C52]/15 text-[#E65C52] border-[#E65C52]/40",
};

const PRIORITY_BADGE: Record<Priority, string> = {
  LOW: "bg-[#FFF8ED] text-[#756B78] border border-[#E7DCC8]",
  MEDIUM: "bg-[#F5A623]/20 text-[#24142F]",
  HIGH: "bg-[#D98216] text-white",
  CRITICAL: "bg-[#E65C52] text-white",
};

export default function CoordinatorPage() {
  return (
    <RequireAuth allowedRoles={["COORDINATOR", "EVENT_ADMIN"]}>
      <CoordinatorPageInner />
    </RequireAuth>
  );
}

function CoordinatorPageInner() {
  const { user } = useAuth();
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [zones, setZones] = useState<ZoneRecord[]>([]);

  const [statusFilter, setStatusFilter] = useState<IncidentStatus | "">("");
  const [categoryFilter, setCategoryFilter] = useState<IncidentCategory | "">(
    ""
  );
  const [priorityFilter, setPriorityFilter] = useState<Priority | "">("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [searchFilter, setSearchFilter] = useState("");

  const [incidents, setIncidents] = useState<IncidentListItem[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);

  const [selectedIncidentId, setSelectedIncidentId] = useState<string>("");
  const [detail, setDetail] = useState<IncidentDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Phase 2A mutation states
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [selectedPriority, setSelectedPriority] = useState<Priority>("MEDIUM");
  const [noteInput, setNoteInput] = useState("");

  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  // Phase 2B responder & assignment states
  const [responders, setResponders] = useState<ResponderRecord[]>([]);
  const [selectedResponderId, setSelectedResponderId] = useState("");
  const [ackMinutes, setAckMinutes] = useState(10);
  const [showAddResponder, setShowAddResponder] = useState(false);
  const [newRespName, setNewRespName] = useState("");
  const [newRespContact, setNewRespContact] = useState("");
  const [reviewRejectNote, setReviewRejectNote] = useState("");
  const [showReviewReject, setShowReviewReject] = useState(false);

  // Phase 2C Audit & Phase 6 Map states
  const [viewMode, setViewMode] = useState<"queue" | "map" | "audit">("queue");
  const [histActionFilter, setHistActionFilter] = useState("");
  const [histActorFilter, setHistActorFilter] = useState("");
  const [histRoleFilter, setHistRoleFilter] = useState<ActorRole | "">("");
  const [histFromDate, setHistFromDate] = useState("");
  const [histToDate, setHistToDate] = useState("");

  const [eventAudit, setEventAudit] = useState<IncidentHistoryRecord[]>([]);
  const [loadingEventAudit, setLoadingEventAudit] = useState(false);
  const [auditAction, setAuditAction] = useState("");
  const [auditActor, setAuditActor] = useState("");
  const [auditRole, setAuditRole] = useState<ActorRole | "">("");
  const [auditIncidentId, setAuditIncidentId] = useState("");
  const [auditFrom, setAuditFrom] = useState("");
  const [auditTo, setAuditTo] = useState("");

  // Phase 2E AI Review states
  const [showAiModify, setShowAiModify] = useState(false);
  const [aiModCategory, setAiModCategory] = useState<IncidentCategory>("OTHER");
  const [aiModPriority, setAiModPriority] = useState<Priority>("MEDIUM");
  const [aiModNote, setAiModNote] = useState("");

  useEffect(() => {
    listEvents()
      .then((list) => {
        setEvents(list);
        if (list[0]) {
          setSelectedEventId(list[0].event_id);
        } else {
          setLoadingQueue(false);
        }
      })
      .catch((err) => {
        setQueueError(
          err instanceof Error ? err.message : "Failed to load events"
        );
        setLoadingQueue(false);
      });
  }, []);

  const loadQueue = useCallback(async () => {
    if (!selectedEventId) return;
    setLoadingQueue(true);
    setQueueError(null);
    try {
      const [zoneList, queueRes, responderList] = await Promise.all([
        listZones(selectedEventId),
        listIncidents(selectedEventId, {
          status: statusFilter || undefined,
          category: categoryFilter || undefined,
          priority: priorityFilter || undefined,
          zone_id: zoneFilter || undefined,
          search: searchFilter.trim() || undefined,
        }),
        listResponders(selectedEventId),
      ]);
      setZones(zoneList);
      setIncidents(queueRes.incidents);
      setResponders(responderList);
      const firstAvail = responderList.find((r) => r.status === "AVAILABLE");
      setSelectedResponderId((prev) => {
        if (
          prev &&
          responderList.some(
            (r) => r.responder_id === prev && r.status === "AVAILABLE"
          )
        ) {
          return prev;
        }
        return firstAvail?.responder_id ?? "";
      });
      setSelectedIncidentId((prev) => {
        if (prev && queueRes.incidents.some((i) => i.incident_id === prev)) {
          return prev;
        }
        return queueRes.incidents[0]?.incident_id ?? "";
      });
    } catch (err) {
      setQueueError(
        err instanceof Error ? err.message : "Failed to load incident queue"
      );
    } finally {
      setLoadingQueue(false);
    }
  }, [
    selectedEventId,
    statusFilter,
    categoryFilter,
    priorityFilter,
    zoneFilter,
    searchFilter,
  ]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const loadEventAudit = useCallback(async () => {
    if (!selectedEventId) return;
    setLoadingEventAudit(true);
    try {
      const res = await listEventAuditHistory(selectedEventId, {
        action: auditAction || undefined,
        actor_id: auditActor.trim() || undefined,
        actor_role: auditRole || undefined,
        incident_id: auditIncidentId.trim() || undefined,
        from: auditFrom || undefined,
        to: auditTo || undefined,
      });
      setEventAudit(res.history);
    } catch {
      setEventAudit([]);
    } finally {
      setLoadingEventAudit(false);
    }
  }, [
    selectedEventId,
    auditAction,
    auditActor,
    auditRole,
    auditIncidentId,
    auditFrom,
    auditTo,
  ]);

  useEffect(() => {
    if (viewMode === "audit") {
      loadEventAudit();
    }
  }, [viewMode, loadEventAudit]);

  useEffect(() => {
    if (!selectedIncidentId) {
      setDetail(null);
      return;
    }
    let mounted = true;
    setLoadingDetail(true);
    setActionError(null);
    setActionSuccess(null);
    setRejectModalOpen(false);
    setRejectReason("");
    setShowReviewReject(false);
    setReviewRejectNote("");
    getIncidentDetail(selectedIncidentId)
      .then((d) => {
        if (mounted) {
          setDetail(d);
          setSelectedPriority(d.incident.priority);
          if (d.ai_analysis?.structured) {
            setAiModCategory(d.ai_analysis.structured.suggested_category);
            setAiModPriority(d.ai_analysis.structured.suggested_urgency);
          }
          setShowAiModify(false);
          setAiModNote("");
        }
      })
      .catch(() => {
        if (mounted) setDetail(null);
      })
      .finally(() => {
        if (mounted) setLoadingDetail(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedIncidentId]);

  async function applyDetailUpdate(updated: IncidentDetail, message: string) {
    setDetail(updated);
    setSelectedPriority(updated.incident.priority);
    setActionSuccess(message);
    setActionError(null);
    await loadQueue();
  }

  async function handleStatusTransition(
    targetStatus: IncidentStatus,
    reason?: string
  ) {
    if (!detail) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await transitionIncidentStatus(
        detail.incident.incident_id,
        {
          status: targetStatus,
          expected_version: detail.incident.version,
          ...(reason ? { reason } : {}),
        }
      );
      setRejectModalOpen(false);
      setRejectReason("");
      await applyDetailUpdate(
        updated,
        `Status updated to ${updated.incident.status} (v${updated.incident.version}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to update status"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handlePriorityUpdate() {
    if (!detail) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await updateIncidentPriority(
        detail.incident.incident_id,
        {
          priority: selectedPriority,
          expected_version: detail.incident.version,
        }
      );
      await applyDetailUpdate(
        updated,
        `Priority updated to ${updated.incident.priority} (v${updated.incident.version}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to update priority"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !noteInput.trim()) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await addCoordinatorNote(detail.incident.incident_id, {
        note: noteInput.trim(),
        expected_version: detail.incident.version,
      });
      setNoteInput("");
      await applyDetailUpdate(updated, "Internal coordinator note added.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to add note"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleAssignResponder(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !selectedResponderId) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await assignIncident(detail.incident.incident_id, {
        responder_id: selectedResponderId,
        expected_version: detail.incident.version,
        acknowledgement_deadline_minutes: ackMinutes,
      });
      await applyDetailUpdate(
        updated,
        `Incident assigned (v${updated.incident.version}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to assign responder"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCreateResponder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEventId || !newRespName.trim() || !newRespContact.trim()) return;
    setActionLoading(true);
    setActionError(null);
    try {
      await createResponder(selectedEventId, {
        name: newRespName.trim(),
        contact: newRespContact.trim(),
        status: "AVAILABLE",
      });
      setNewRespName("");
      setNewRespContact("");
      setShowAddResponder(false);
      await loadQueue();
      setActionSuccess("Responder added to event roster.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to create responder"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleReviewCompletion(
    assignmentId: string,
    decision: "APPROVE" | "REJECT"
  ) {
    if (!detail) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await reviewAssignmentCompletion(
        detail.incident.incident_id,
        {
          assignment_id: assignmentId,
          decision,
          expected_version: detail.incident.version,
          ...(decision === "REJECT" ? { note: reviewRejectNote.trim() } : {}),
        }
      );
      setShowReviewReject(false);
      setReviewRejectNote("");
      await applyDetailUpdate(
        updated,
        decision === "APPROVE"
          ? `Completion approved. Incident marked RESOLVED (v${updated.incident.version}).`
          : `Completion rejected; returned to responder (v${updated.incident.version}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to review completion"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleReviewAi(decision: "ACCEPT" | "MODIFY" | "REJECT") {
    if (!detail) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await reviewAiAnalysis(detail.incident.incident_id, {
        decision,
        expected_version: detail.incident.version,
        ...(decision === "MODIFY"
          ? { category: aiModCategory, priority: aiModPriority }
          : {}),
        ...(aiModNote.trim() ? { note: aiModNote.trim() } : {}),
      });
      setShowAiModify(false);
      setAiModNote("");
      await applyDetailUpdate(
        updated,
        `AI suggestion ${decision.toLowerCase()}ed (v${updated.incident.version}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to review AI analysis"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleRetryAi() {
    if (!detail) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await retryAiAnalysis(detail.incident.incident_id);
      await applyDetailUpdate(updated, "AI analysis re-run completed.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to retry AI analysis"
      );
    } finally {
      setActionLoading(false);
    }
  }

  async function handleLinkOrSeparate(
    targetIncidentId: string,
    relationshipType: IncidentLinkAction
  ) {
    if (!detail) return;
    setActionLoading(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await linkOrSeparateIncident(detail.incident.incident_id, {
        target_incident_id: targetIncidentId,
        relationship_type: relationshipType,
        expected_version: detail.incident.version,
      });
      const label =
        relationshipType === "DUPLICATE"
          ? "Confirmed duplicate link"
          : relationshipType === "RELATED"
            ? "Linked as related incident"
            : "Marked incidents as separate";
      await applyDetailUpdate(
        updated,
        `${label} (v${updated.incident.version}).`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to update incident link"
      );
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="rounded-2xl bg-[#24142F] p-6 text-[#FFF8ED] shadow-md border border-[#3B234A] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5A623] text-[#191820]">
              <ClipboardList className="w-5 h-5" />
            </span>
            <span>Coordinator Incident Command</span>
          </h1>
          <p className="text-sm text-[#B9A5D8] mt-1">
            Inspect incoming reports verbatim, review AI structuring &amp;
            related matches, dispatch responders, and monitor venue clusters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#321D40] border border-[#B9A5D8]/30 px-3 py-1 text-xs font-medium text-[#FFF8ED]">
            <ShieldAlert className="w-3.5 h-3.5 text-[#F5A623]" />
            <span>
              {user?.display_name ?? "User"} ({user?.role} ·{" "}
              {user?.auth_mode === "local_dev" ? "LOCAL_DEV" : "Cognito"})
            </span>
          </span>
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="rounded-lg border border-[#B9A5D8]/35 bg-[#191820] px-3 py-2 text-xs font-semibold text-[#FFF8ED] focus:border-[#F5A623] focus:outline-none"
          >
            {events.map((evt) => (
              <option key={evt.event_id} value={evt.event_id}>
                {evt.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              loadQueue();
              if (viewMode === "audit") loadEventAudit();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B9A5D8]/35 bg-[#321D40] px-3 py-2 text-xs font-semibold text-[#FFF8ED] hover:bg-[#3F2650]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* View Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E7DCC8] pb-3">
        <button
          type="button"
          onClick={() => setViewMode("queue")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            viewMode === "queue"
              ? "bg-[#24142F] text-[#F5A623]"
              : "bg-white border border-[#E7DCC8] text-[#24142F] hover:bg-[#FFF8ED]"
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          <span>Incident Queue</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("map")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            viewMode === "map"
              ? "bg-[#24142F] text-[#F5A623]"
              : "bg-white border border-[#E7DCC8] text-[#24142F] hover:bg-[#FFF8ED]"
          }`}
        >
          <MapIcon className="w-4 h-4" />
          <span>Venue Zone Map</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("audit")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            viewMode === "audit"
              ? "bg-[#24142F] text-[#F5A623]"
              : "bg-white border border-[#E7DCC8] text-[#24142F] hover:bg-[#FFF8ED]"
          }`}
        >
          <History className="w-4 h-4" />
          <span>Event Audit Log</span>
        </button>
      </div>

      {/* Event Responders Roster Bar */}
      <div className="rounded-2xl border border-[#E7DCC8] bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#24142F]">
            <Users className="w-4 h-4 text-[#D98216]" />
            <span>
              Event Responders ({responders.length} total ·{" "}
              <span className="text-[#16866A]">
                {responders.filter((r) => r.status === "AVAILABLE").length}{" "}
                available
              </span>
              )
            </span>
          </div>
          {user?.role === "EVENT_ADMIN" && (
            <button
              type="button"
              onClick={() => setShowAddResponder((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E7DCC8] bg-[#FFF8ED] px-2.5 py-1 text-xs font-semibold text-[#24142F] hover:bg-[#F5EBD8]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{showAddResponder ? "Close" : "Add Responder"}</span>
            </button>
          )}
        </div>

        {responders.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {responders.map((r) => (
              <span
                key={r.responder_id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                  r.status === "AVAILABLE"
                    ? "bg-[#16866A]/10 border-[#16866A]/35 text-[#16866A]"
                    : r.status === "BUSY"
                      ? "bg-[#F5A623]/15 border-[#D98216]/40 text-[#24142F]"
                      : "bg-[#FFF8ED] border-[#E7DCC8] text-[#756B78]"
                }`}
              >
                <span className="font-semibold">{r.name}</span>
                <span className="text-[10px] font-bold uppercase">
                  {r.status}
                </span>
              </span>
            ))}
          </div>
        )}

        {showAddResponder && (
          <form
            onSubmit={handleCreateResponder}
            className="pt-2 border-t border-[#E7DCC8] flex flex-wrap gap-2"
          >
            <input
              type="text"
              required
              minLength={2}
              value={newRespName}
              onChange={(e) => setNewRespName(e.target.value)}
              placeholder="Responder name (e.g., Vikram Singh)"
              className="flex-1 min-w-[180px] rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
            <input
              type="text"
              required
              minLength={3}
              value={newRespContact}
              onChange={(e) => setNewRespContact(e.target.value)}
              placeholder="Synthetic contact (e.g., Radio Ch-4)"
              className="flex-1 min-w-[180px] rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
            <button
              type="submit"
              disabled={actionLoading}
              className="rounded-lg bg-[#F5A623] px-3 py-1.5 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
            >
              Save Responder
            </button>
          </form>
        )}
      </div>

      {/* Static Venue Zone Map View (Phase 6) */}
      {viewMode === "map" ? (
        <VenueZoneMap
          eventName={
            events.find((e) => e.event_id === selectedEventId)?.name ??
            "Selected Event"
          }
          zones={zones}
          incidents={incidents}
          onSelectIncident={(incId) => {
            setSelectedIncidentId(incId);
            setViewMode("queue");
          }}
        />
      ) : viewMode === "audit" ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E7DCC8] bg-white p-4 shadow-sm grid gap-3 sm:grid-cols-6">
            <input
              type="text"
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value.toUpperCase())}
              placeholder="Action (e.g. STATUS_CHANGED)"
              className="rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
            <input
              type="text"
              value={auditActor}
              onChange={(e) => setAuditActor(e.target.value)}
              placeholder="Actor ID..."
              className="rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
            <select
              value={auditRole}
              onChange={(e) => setAuditRole(e.target.value as ActorRole | "")}
              className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            >
              <option value="">All Roles</option>
              {ACTOR_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={auditIncidentId}
              onChange={(e) => setAuditIncidentId(e.target.value)}
              placeholder="Incident ID (inc_...)"
              className="rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
            <input
              type="date"
              value={auditFrom}
              onChange={(e) => setAuditFrom(e.target.value)}
              aria-label="Audit from date"
              className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
            <input
              type="date"
              value={auditTo}
              onChange={(e) => setAuditTo(e.target.value)}
              aria-label="Audit to date"
              className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-[#E7DCC8] bg-white shadow-sm overflow-hidden">
            <div className="border-b border-[#E7DCC8] bg-[#FFF8ED] px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#24142F] flex justify-between">
              <span>Event Audit Records ({eventAudit.length})</span>
              <span className="text-[#756B78]">Append-Only · Immutable</span>
            </div>
            {loadingEventAudit ? (
              <div className="p-8 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
                <span>Loading event audit log...</span>
              </div>
            ) : eventAudit.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#756B78]">
                No audit records match the selected filters.
              </div>
            ) : (
              <div className="divide-y divide-[#E7DCC8]">
                {eventAudit.map((h) => (
                  <div
                    key={h.history_id}
                    className="p-4 text-xs flex flex-wrap items-start justify-between gap-3 hover:bg-[#FFF8ED]/50"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#24142F]">
                          {h.action}
                        </span>
                        <span className="rounded bg-[#24142F] px-1.5 py-0.5 text-[10px] font-bold text-[#F5A623]">
                          {h.actor_role}
                        </span>
                        <span className="rounded bg-[#FFF8ED] border border-[#E7DCC8] px-1.5 py-0.5 text-[10px] font-medium text-[#24142F]">
                          {h.actor_id}
                        </span>
                        {h.previous_value && h.new_value && (
                          <span className="text-[#756B78]">
                            {h.previous_value} → {h.new_value}
                          </span>
                        )}
                      </div>
                      {h.reason && (
                        <div className="text-[#E65C52]">Reason: {h.reason}</div>
                      )}
                      {h.note && (
                        <div className="text-[#191820]">Note: {h.note}</div>
                      )}
                      <div className="text-[11px] text-[#756B78]">
                        {new Date(h.timestamp).toLocaleString()} · ID:{" "}
                        <code>{h.history_id}</code>
                        {h.assignment_id ? ` · Assignment: ${h.assignment_id}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIncidentId(h.incident_id);
                        setViewMode("queue");
                      }}
                      className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1 text-[11px] font-bold text-[#D98216] hover:bg-[#FFF8ED]"
                    >
                      Inspect {h.incident_id}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
      {/* Filters */}
      <div className="rounded-2xl border border-[#E7DCC8] bg-white p-4 shadow-sm grid gap-3 sm:grid-cols-5">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-[#D98216] shrink-0" />
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Search ref or text..."
            className="w-full rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-1.5 text-sm focus:border-[#D98216] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as IncidentStatus | "")
          }
          className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-sm focus:border-[#D98216] focus:outline-none"
        >
          <option value="">All Statuses</option>
          {INCIDENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) =>
            setCategoryFilter(e.target.value as IncidentCategory | "")
          }
          className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-sm focus:border-[#D98216] focus:outline-none"
        >
          <option value="">All Categories</option>
          {INCIDENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as Priority | "")}
          aria-label="Filter by priority"
          className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-sm focus:border-[#D98216] focus:outline-none"
        >
          <option value="">All Priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          value={zoneFilter}
          onChange={(e) => setZoneFilter(e.target.value)}
          className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-sm focus:border-[#D98216] focus:outline-none"
        >
          <option value="">All Zones</option>
          {zones.map((z) => (
            <option key={z.zone_id} value={z.zone_id}>
              {z.name}
            </option>
          ))}
        </select>
      </div>

      {queueError && (
        <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 px-4 py-3 text-sm text-[#191820] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-[#E65C52] mt-0.5 shrink-0" />
          <span>{queueError}</span>
        </div>
      )}

      {/* Split Queue & Detail */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Queue List */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E7DCC8] bg-white shadow-sm overflow-hidden">
          <div className="border-b border-[#E7DCC8] bg-[#FFF8ED] px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#24142F] flex justify-between">
            <span>Incidents ({incidents.length})</span>
            <span className="text-[#756B78]">Newest First</span>
          </div>

          {loadingQueue ? (
            <div className="p-8 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
              <span>Loading queue...</span>
            </div>
          ) : incidents.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#756B78]">
              No incidents match the current filters. Submit a report via a zone
              QR link to see it appear here.
            </div>
          ) : (
            <div className="divide-y divide-[#E7DCC8] max-h-[680px] overflow-y-auto">
              {incidents.map((inc) => {
                const selected = inc.incident_id === selectedIncidentId;
                return (
                  <button
                    key={inc.incident_id}
                    type="button"
                    onClick={() => setSelectedIncidentId(inc.incident_id)}
                    className={`w-full text-left p-4 transition-colors ${
                      selected
                        ? "bg-[#FFF8ED] border-l-4 border-[#F5A623]"
                        : "hover:bg-[#FFF8ED]/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#24142F]">
                        {inc.reference_code}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${PRIORITY_BADGE[inc.priority]}`}
                        >
                          {inc.priority}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[inc.status]}`}
                        >
                          {inc.status}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-xs font-medium text-[#24142F]">
                      <span className="rounded bg-[#24142F]/10 text-[#24142F] px-1.5 py-0.5 font-semibold">
                        {inc.category}
                      </span>
                      <span className="text-[#756B78] truncate">
                        {inc.zone_name}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#191820] line-clamp-2">
                      {inc.summary}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#756B78]">
                      <span>{new Date(inc.created_at).toLocaleString()}</span>
                      {inc.ai_status && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            inc.ai_status === "COMPLETED"
                              ? "bg-[#24142F] text-[#F5A623]"
                              : inc.ai_status === "FAILED"
                                ? "bg-[#E65C52]/15 text-[#E65C52]"
                                : "bg-[#FFF8ED] text-[#756B78]"
                          }`}
                        >
                          AI: {inc.ai_status}
                          {inc.ai_review_status
                            ? ` (${inc.ai_review_status})`
                            : ""}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detail Pane */}
        <div className="lg:col-span-7 rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm">
          {loadingDetail ? (
            <div className="py-16 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
              <span>Loading incident details...</span>
            </div>
          ) : !detail ? (
            <div className="py-16 text-center text-sm text-[#756B78]">
              Select an incident from the queue to view the original attendee
              report and lifecycle controls.
            </div>
          ) : (
            <div className="space-y-6">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7DCC8] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#24142F]">
                      {detail.incident.reference_code}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[detail.incident.status]}`}
                    >
                      {detail.incident.status}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-bold ${PRIORITY_BADGE[detail.incident.priority]}`}
                    >
                      {detail.incident.priority}
                    </span>
                    <span className="text-xs text-[#756B78]">
                      v{detail.incident.version}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-[#24142F] mt-1">
                    {CATEGORY_LABELS[detail.incident.category]}
                  </h2>
                </div>
                <div className="text-right text-xs text-[#756B78] space-y-1">
                  <div className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {new Date(detail.incident.created_at).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    Event:{" "}
                    <strong className="text-[#24142F]">
                      {events.find((e) => e.event_id === detail.incident.event_id)
                        ?.name ?? detail.incident.event_id}
                    </strong>
                  </div>
                  <div>
                    Zone:{" "}
                    <strong className="text-[#24142F]">
                      {detail.zone?.name ?? detail.incident.zone_id}
                    </strong>
                  </div>
                </div>
              </div>

              {actionError && (
                <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 px-4 py-2.5 text-sm text-[#191820] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-[#E65C52] mt-0.5 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}
              {actionSuccess && (
                <div className="rounded-xl border border-[#16866A]/40 bg-[#16866A]/10 px-4 py-2.5 text-sm text-[#191820] flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#16866A] mt-0.5 shrink-0" />
                  <span>{actionSuccess}</span>
                </div>
              )}

              {detail.incident.rejection_reason && (
                <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 p-3.5 text-sm text-[#191820]">
                  <strong className="text-[#E65C52]">Rejection Reason:</strong>{" "}
                  {detail.incident.rejection_reason}
                </div>
              )}

              {user?.role !== "COORDINATOR" && (
                <div className="rounded-xl border border-[#D98216]/40 bg-[#F5A623]/10 px-4 py-2.5 text-xs text-[#24142F]">
                  Signed in as <strong>{user?.role}</strong> — viewing incident
                  queue and audit history in read-only mode. Sign in as a{" "}
                  <strong>COORDINATOR</strong> to verify, prioritize, assign, or
                  resolve incidents.
                </div>
              )}

              {/* Lifecycle & Priority Controls */}
              {user?.role === "COORDINATOR" && (
              <div className="rounded-2xl border border-[#E7DCC8] bg-[#FFF8ED] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#24142F]">
                    Lifecycle Actions (Next Valid Transitions)
                  </span>
                  {actionLoading && (
                    <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {detail.allowed_next_statuses
                    .filter((s) => s !== "REJECTED")
                    .map((nextStatus) => (
                      <button
                        key={nextStatus}
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleStatusTransition(nextStatus)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                          nextStatus === "VERIFIED"
                            ? "bg-[#F5A623] text-[#191820] hover:bg-[#D98216]"
                            : nextStatus === "RESOLVED"
                              ? "bg-[#16866A] text-white hover:bg-[#126d56]"
                              : "bg-white border border-[#E7DCC8] text-[#24142F] hover:bg-[#F5EBD8]"
                        }`}
                      >
                        Move to {nextStatus}
                      </button>
                    ))}

                  {detail.allowed_next_statuses.includes("REJECTED") && (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => setRejectModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E65C52] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#cf4c43] disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject Incident</span>
                    </button>
                  )}
                </div>

                {/* Rejection Confirmation Box */}
                {rejectModalOpen && (
                  <div className="rounded-xl border border-[#E65C52]/40 bg-white p-4 space-y-3">
                    <div className="text-sm font-bold text-[#E65C52]">
                      Confirm Incident Rejection
                    </div>
                    <p className="text-xs text-[#756B78]">
                      Please provide a clear reason (at least 5 characters). This
                      will be recorded in the immutable audit log and kept
                      internal.
                    </p>
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="e.g., Duplicate report or false alarm confirmed on site"
                      className="w-full rounded-lg border border-[#E7DCC8] px-3 py-2 text-sm focus:border-[#E65C52] focus:outline-none"
                    />
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setRejectModalOpen(false);
                          setRejectReason("");
                        }}
                        className="rounded-lg border border-[#E7DCC8] px-3 py-1.5 text-xs font-medium text-[#756B78] hover:bg-[#FFF8ED]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={
                          actionLoading || rejectReason.trim().length < 5
                        }
                        onClick={() =>
                          handleStatusTransition(
                            "REJECTED",
                            rejectReason.trim()
                          )
                        }
                        className="rounded-lg bg-[#E65C52] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#cf4c43] disabled:opacity-50"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                )}

                {/* Priority Selector */}
                <div className="pt-3 border-t border-[#E7DCC8] flex flex-wrap items-center gap-3">
                  <label className="text-xs font-bold text-[#24142F]">
                    Priority:
                  </label>
                  <select
                    value={selectedPriority}
                    onChange={(e) =>
                      setSelectedPriority(e.target.value as Priority)
                    }
                    className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#24142F] focus:border-[#D98216] focus:outline-none"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={
                      actionLoading ||
                      selectedPriority === detail.incident.priority
                    }
                    onClick={handlePriorityUpdate}
                    className="rounded-lg bg-[#24142F] px-3 py-1.5 text-xs font-semibold text-[#F5A623] hover:bg-[#382148] disabled:opacity-40"
                  >
                    Update Priority
                  </button>
                </div>
              </div>
              )}

              {/* Responder Assignment & Completion Review */}
              <div className="rounded-2xl border border-[#E7DCC8] bg-white p-4 space-y-4">
                <h3 className="text-sm font-bold text-[#24142F] flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#D98216]" />
                  <span>Responder Assignment</span>
                </h3>

                {(() => {
                  const activeAsgn = detail.assignments.find(
                    (a) => a.status !== "CLOSED"
                  );
                  return (
                    <>
                      {activeAsgn ? (
                        <div className="rounded-xl border border-[#E7DCC8] bg-[#FFF8ED] p-3.5 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#24142F] text-sm">
                              {activeAsgn.responder_name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {activeAsgn.is_overdue && (
                                <span className="rounded-full bg-[#E65C52] px-2 py-0.5 text-[10px] font-bold text-white">
                                  OVERDUE ACK
                                </span>
                              )}
                              <span className="rounded-full bg-[#24142F] px-2.5 py-0.5 text-[11px] font-semibold text-[#F5A623]">
                                {activeAsgn.status}
                              </span>
                            </div>
                          </div>
                          <div className="text-[#756B78] flex flex-wrap gap-x-4 gap-y-1">
                            <span>
                              Assigned:{" "}
                              {new Date(activeAsgn.assigned_at).toLocaleString()}
                            </span>
                            <span>
                              Ack Deadline:{" "}
                              {new Date(
                                activeAsgn.acknowledgement_deadline
                              ).toLocaleString()}
                            </span>
                            {activeAsgn.acknowledged_at && (
                              <span>
                                Acknowledged:{" "}
                                {new Date(
                                  activeAsgn.acknowledged_at
                                ).toLocaleString()}
                              </span>
                            )}
                          </div>

                          {activeAsgn.status === "COMPLETION_SUBMITTED" && (
                            <div className="mt-3 rounded-xl border border-[#16866A]/40 bg-white p-3 space-y-3">
                              <div className="text-xs font-bold text-[#16866A]">
                                Responder Submitted Completion for Review
                              </div>
                              <p className="text-sm text-[#191820] bg-[#FFF8ED] rounded-lg p-2.5 border border-[#E7DCC8]">
                                {activeAsgn.resolution_notes}
                              </p>
                              {user?.role === "COORDINATOR" && (
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={actionLoading}
                                  onClick={() =>
                                    handleReviewCompletion(
                                      activeAsgn.assignment_id,
                                      "APPROVE"
                                    )
                                  }
                                  className="rounded-lg bg-[#16866A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#126d56] disabled:opacity-50"
                                >
                                  Approve &amp; Mark RESOLVED
                                </button>
                                <button
                                  type="button"
                                  disabled={actionLoading}
                                  onClick={() => setShowReviewReject(true)}
                                  className="rounded-lg border border-[#E65C52]/40 bg-[#E65C52]/10 px-3 py-1.5 text-xs font-bold text-[#E65C52] hover:bg-[#E65C52]/20 disabled:opacity-50"
                                >
                                  Request Rework
                                </button>
                              </div>
                              )}
                              {showReviewReject && (
                                <div className="space-y-2 pt-2 border-t border-[#E7DCC8]">
                                  <input
                                    type="text"
                                    value={reviewRejectNote}
                                    onChange={(e) =>
                                      setReviewRejectNote(e.target.value)
                                    }
                                    placeholder="Reason for requesting rework (min 5 chars)..."
                                    className="w-full rounded-lg border border-[#E7DCC8] px-3 py-1.5 text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      actionLoading ||
                                      reviewRejectNote.trim().length < 5
                                    }
                                    onClick={() =>
                                      handleReviewCompletion(
                                        activeAsgn.assignment_id,
                                        "REJECT"
                                      )
                                    }
                                    className="rounded-lg bg-[#E65C52] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#cf4c43] disabled:opacity-50"
                                  >
                                    Confirm Rework Request
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-[#756B78]">
                          No active responder assigned.
                        </p>
                      )}

                      {user?.role === "COORDINATOR" &&
                        (detail.incident.status === "VERIFIED" ||
                          detail.incident.status === "ASSIGNED" ||
                          detail.incident.status === "IN_PROGRESS") && (
                        <form
                          onSubmit={handleAssignResponder}
                          className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7DCC8]"
                        >
                          <select
                            value={selectedResponderId}
                            onChange={(e) =>
                              setSelectedResponderId(e.target.value)
                            }
                            className="flex-1 min-w-[200px] rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1.5 text-xs font-medium focus:border-[#D98216] focus:outline-none"
                          >
                            <option value="">
                              Select available responder...
                            </option>
                            {responders
                              .filter((r) => r.status === "AVAILABLE")
                              .map((r) => (
                                <option
                                  key={r.responder_id}
                                  value={r.responder_id}
                                >
                                  {r.name} ({r.contact})
                                </option>
                              ))}
                          </select>
                          <label className="text-xs text-[#756B78] flex items-center gap-1">
                            <span>Ack (min):</span>
                            <input
                              type="number"
                              min={1}
                              max={1440}
                              value={ackMinutes}
                              onChange={(e) =>
                                setAckMinutes(Number(e.target.value) || 10)
                              }
                              className="w-16 rounded-lg border border-[#E7DCC8] px-2 py-1 text-xs"
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={actionLoading || !selectedResponderId}
                            className="rounded-lg bg-[#F5A623] px-3 py-1.5 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-40"
                          >
                            {activeAsgn
                              ? "Reassign Responder"
                              : "Assign Responder"}
                          </button>
                        </form>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Original Attendee Reports (Immutable) */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-[#24142F] flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#D98216]" />
                  <span>Original Attendee Report (Preserved Verbatim)</span>
                </h3>

                {detail.reports.map((rep) => (
                  <div
                    key={rep.report_id}
                    className="rounded-2xl border border-[#E7DCC8] bg-[#FFF8ED] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#756B78]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#16866A]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          {rep.anonymous ? "Anonymous Attendee" : "Identified"}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#D98216]" />
                        <span>
                          Received:{" "}
                          {new Date(rep.server_received_at).toLocaleString()}
                        </span>
                      </span>
                    </div>

                    <p className="text-sm text-[#191820] whitespace-pre-wrap bg-white rounded-xl border border-[#E7DCC8] p-3.5">
                      {rep.original_text}
                    </p>

                    {rep.media_keys.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#756B78]">
                          Attached Photographs ({rep.media_keys.length})
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {rep.media_keys.map((key) => {
                            const mediaSrc =
                              detail.media_urls?.[key] ??
                              getLocalMediaPreviewUrl(key);
                            return (
                            <a
                              key={key}
                              href={mediaSrc}
                              target="_blank"
                              rel="noreferrer"
                              className="block rounded-xl overflow-hidden border border-[#E7DCC8] bg-white"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={mediaSrc}
                                alt="Incident evidence"
                                className="w-full h-28 object-cover"
                              />
                            </a>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Phase 2E: AI Incident Analysis (Separate from Original Report) */}
              <div className="rounded-2xl border border-[#B9A5D8]/60 bg-[#24142F]/[0.04] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#24142F] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#D98216]" />
                    <span>AI Structuring Assistant (Advisory Only)</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    {detail.ai_analysis && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          detail.ai_analysis.is_mock
                            ? "bg-[#F5A623]/20 text-[#24142F] border border-[#D98216]/40"
                            : "bg-[#24142F] text-[#F5A623]"
                        }`}
                      >
                        {detail.ai_analysis.is_mock
                          ? "MOCK AI (Local Dev — Not Bedrock)"
                          : `Bedrock (${detail.ai_analysis.model_id})`}
                      </span>
                    )}
                    {user?.role === "COORDINATOR" && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleRetryAi}
                        className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#24142F] hover:bg-[#FFF8ED] disabled:opacity-50"
                      >
                        Retry AI Analysis
                      </button>
                    )}
                  </div>
                </div>

                {!detail.ai_analysis ? (
                  <p className="text-xs text-[#756B78]">
                    No AI analysis recorded for this incident. Click &quot;Retry AI
                    Analysis&quot; to generate advisory suggestions, or process
                    manually.
                  </p>
                ) : detail.ai_analysis.status !== "COMPLETED" ||
                  !detail.ai_analysis.structured ? (
                  <div className="rounded-xl border border-[#D98216]/40 bg-[#F5A623]/15 p-3 text-xs text-[#24142F]">
                    <strong>AI Analysis {detail.ai_analysis.status}:</strong>{" "}
                    {detail.ai_analysis.error_message ||
                      "AI service unavailable. You can process this incident manually or retry."}
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-white border border-[#E7DCC8] px-2 py-0.5 font-semibold text-[#24142F]">
                        Suggested: {detail.ai_analysis.structured.suggested_category}
                      </span>
                      <span className="rounded bg-white border border-[#E7DCC8] px-2 py-0.5 font-semibold text-[#24142F]">
                        Urgency: {detail.ai_analysis.structured.suggested_urgency}
                      </span>
                      <span className="rounded bg-white border border-[#E7DCC8] px-2 py-0.5 font-semibold text-[#756B78]">
                        Confidence: {detail.ai_analysis.structured.confidence_band}
                        {detail.ai_analysis.structured.confidence_score !==
                        undefined
                          ? ` (${Math.round(detail.ai_analysis.structured.confidence_score * 100)}%)`
                          : ""}
                      </span>
                      <span className="rounded bg-white border border-[#E7DCC8] px-2 py-0.5 text-[#756B78]">
                        Lang: {detail.ai_analysis.structured.language_detected}
                      </span>
                      <span className="rounded-full bg-[#24142F] text-[#F5A623] px-2.5 py-0.5 text-[10px] font-bold">
                        Review: {detail.ai_analysis.review_status}
                      </span>
                    </div>

                    <div className="rounded-xl bg-white border border-[#E7DCC8] p-3 space-y-1.5">
                      <div className="text-[#191820] font-semibold">
                        {detail.ai_analysis.structured.summary}
                      </div>
                      <div className="text-[#756B78]">
                        <strong className="text-[#24142F]">Explanation:</strong>{" "}
                        {detail.ai_analysis.structured.explanation}
                      </div>
                      {detail.ai_analysis.structured.recommended_attention && (
                        <div className="text-[#24142F] bg-[#FFF8ED] border border-[#E7DCC8] rounded-lg px-2.5 py-1.5">
                          <strong>Recommended Attention:</strong>{" "}
                          {detail.ai_analysis.structured.recommended_attention}
                        </div>
                      )}
                      {detail.ai_analysis.structured.keywords &&
                        detail.ai_analysis.structured.keywords.length > 0 && (
                          <div className="text-[#756B78] flex flex-wrap items-center gap-1">
                            <strong className="text-[#24142F]">Keywords:</strong>
                            {detail.ai_analysis.structured.keywords.map((kw) => (
                              <span
                                key={kw}
                                className="rounded bg-[#FFF8ED] border border-[#E7DCC8] px-1.5 py-0.5 text-[10px] font-medium text-[#24142F]"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        )}
                      {detail.ai_analysis.structured.location_clues.length > 0 && (
                        <div className="text-[#756B78]">
                          <strong className="text-[#24142F]">Location Clues:</strong>{" "}
                          {detail.ai_analysis.structured.location_clues.join(" · ")}
                        </div>
                      )}
                      {detail.ai_analysis.structured.missing_information.length >
                        0 && (
                        <div className="text-[#756B78]">
                          <strong className="text-[#24142F]">Missing Info:</strong>{" "}
                          {detail.ai_analysis.structured.missing_information.join(
                            " · "
                          )}
                        </div>
                      )}
                      {detail.ai_analysis.review_note && (
                        <div className="text-[#191820] border-t border-[#E7DCC8] pt-1.5">
                          <strong className="text-[#24142F]">Coordinator Review Note:</strong>{" "}
                          {detail.ai_analysis.review_note}
                        </div>
                      )}
                    </div>

                    {user?.role === "COORDINATOR" && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleReviewAi("ACCEPT")}
                            className="rounded-lg bg-[#16866A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#126d56] disabled:opacity-50"
                          >
                            Accept AI Suggestions
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => setShowAiModify((p) => !p)}
                            className="rounded-lg border border-[#E7DCC8] bg-white px-3 py-1.5 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED] disabled:opacity-50"
                          >
                            Modify &amp; Apply
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleReviewAi("REJECT")}
                            className="rounded-lg border border-[#E65C52]/40 bg-[#E65C52]/10 px-3 py-1.5 text-xs font-bold text-[#E65C52] hover:bg-[#E65C52]/20 disabled:opacity-50"
                          >
                            Reject AI Suggestions
                          </button>
                        </div>

                        {showAiModify && (
                          <div className="rounded-xl border border-[#E7DCC8] bg-white p-3 space-y-2">
                            <div className="grid gap-2 sm:grid-cols-3">
                              <select
                                value={aiModCategory}
                                onChange={(e) =>
                                  setAiModCategory(
                                    e.target.value as IncidentCategory
                                  )
                                }
                                aria-label="Modified AI category"
                                className="rounded border border-[#E7DCC8] px-2 py-1 text-xs"
                              >
                                {INCIDENT_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={aiModPriority}
                                onChange={(e) =>
                                  setAiModPriority(e.target.value as Priority)
                                }
                                aria-label="Modified AI priority"
                                className="rounded border border-[#E7DCC8] px-2 py-1 text-xs"
                              >
                                {PRIORITIES.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => handleReviewAi("MODIFY")}
                                className="rounded bg-[#F5A623] px-3 py-1 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
                              >
                                Save Modified
                              </button>
                            </div>
                            <input
                              type="text"
                              maxLength={500}
                              value={aiModNote}
                              onChange={(e) => setAiModNote(e.target.value)}
                              placeholder="Optional note explaining AI modification..."
                              className="w-full rounded border border-[#E7DCC8] px-2.5 py-1.5 text-xs focus:border-[#D98216] focus:outline-none"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Phase 4: Related & Duplicate Incidents */}
              <div className="rounded-2xl border border-[#E7DCC8] bg-white p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#24142F] flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-[#D98216]" />
                  <span>
                    Related &amp; Duplicate Reports (Originals Always Preserved)
                  </span>
                </h3>

                {(detail.linked_incidents?.length ?? 0) > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#756B78]">
                      Confirmed Links ({detail.linked_incidents!.length})
                    </div>
                    {detail.linked_incidents!.map((linked) => (
                      <div
                        key={linked.incident_id}
                        className="rounded-xl border border-[#D98216]/40 bg-[#FFF8ED] p-3 text-xs flex flex-wrap items-start justify-between gap-2"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#24142F]">
                              {linked.reference_code}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                linked.relationship_type === "DUPLICATE"
                                  ? "bg-[#F5A623]/25 text-[#24142F]"
                                  : "bg-[#24142F] text-[#F5A623]"
                              }`}
                            >
                              {linked.relationship_type}
                            </span>
                            <span className="text-[#756B78]">
                              {linked.zone_name ?? linked.zone_id} ·{" "}
                              {linked.status}
                            </span>
                          </div>
                          <p className="text-[#191820]">{linked.summary}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIncidentId(linked.incident_id)
                            }
                            className="rounded border border-[#E7DCC8] bg-white px-2 py-1 text-[11px] font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
                          >
                            Inspect
                          </button>
                          {user?.role === "COORDINATOR" && (
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() =>
                                handleLinkOrSeparate(
                                  linked.incident_id,
                                  "SEPARATE"
                                )
                              }
                              className="rounded border border-[#E65C52]/40 bg-[#E65C52]/10 px-2 py-1 text-[11px] font-semibold text-[#E65C52] hover:bg-[#E65C52]/20 disabled:opacity-50"
                            >
                              Unlink / Separate
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {(detail.related_candidates?.length ?? 0) === 0 ? (
                  <p className="text-xs text-[#756B78]">
                    No likely related or duplicate reports detected within this
                    event.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-[#756B78]">
                      Suggested Matches ({detail.related_candidates!.length})
                    </div>
                    {detail.related_candidates!.map((cand) => (
                      <div
                        key={cand.incident_id}
                        className="rounded-xl border border-[#D98216]/35 bg-[#F5A623]/10 p-3 text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#24142F]">
                              {cand.reference_code}
                            </span>
                            <span className="rounded bg-[#24142F] px-2 py-0.5 text-[10px] font-bold text-[#F5A623]">
                              {Math.round(cand.score * 100)}% match · Suggested:{" "}
                              {cand.suggested_relationship}
                            </span>
                            <span className="text-[#756B78]">
                              {cand.zone_name ?? cand.zone_id} · {cand.category}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIncidentId(cand.incident_id)
                            }
                            className="text-[11px] font-bold text-[#D98216] hover:underline"
                          >
                            Inspect
                          </button>
                        </div>
                        <p className="text-[#191820]">{cand.summary}</p>
                        <div className="text-[11px] text-[#756B78]">
                          Signals: {cand.reasons.join(" · ")}
                        </div>
                        {user?.role === "COORDINATOR" && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() =>
                                handleLinkOrSeparate(
                                  cand.incident_id,
                                  "RELATED"
                                )
                              }
                              className="rounded-lg bg-[#24142F] px-2.5 py-1 text-[11px] font-bold text-[#F5A623] hover:bg-[#382148] disabled:opacity-50"
                            >
                              Link Related
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() =>
                                handleLinkOrSeparate(
                                  cand.incident_id,
                                  "DUPLICATE"
                                )
                              }
                              className="rounded-lg bg-[#F5A623] px-2.5 py-1 text-[11px] font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
                            >
                              Confirm Duplicate
                            </button>
                            <button
                              type="button"
                              disabled={actionLoading}
                              onClick={() =>
                                handleLinkOrSeparate(
                                  cand.incident_id,
                                  "SEPARATE"
                                )
                              }
                              className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#24142F] hover:bg-[#FFF8ED] disabled:opacity-50"
                            >
                              Keep Separate
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Internal Coordinator Notes */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-[#24142F] flex items-center gap-2">
                  <MessageSquarePlus className="w-4 h-4 text-[#D98216]" />
                  <span>
                    Internal Coordinator Notes (Never Exposed Publicly)
                  </span>
                </h3>

                {user?.role === "COORDINATOR" && (
                  <form onSubmit={handleAddNote} className="flex gap-2">
                    <input
                      type="text"
                      minLength={2}
                      maxLength={1000}
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add internal coordination note..."
                      className="flex-1 rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={actionLoading || noteInput.trim().length < 2}
                      className="rounded-xl bg-[#F5A623] px-4 py-2 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
                    >
                      Add Note
                    </button>
                  </form>
                )}

                {detail.notes.length === 0 ? (
                  <p className="text-xs text-[#756B78]">
                    No internal notes recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.notes.map((n) => (
                      <div
                        key={n.note_id}
                        className="rounded-xl border border-[#E7DCC8] bg-[#FFF8ED] p-3 text-xs space-y-1"
                      >
                        <div className="flex justify-between text-[#756B78]">
                          <span className="font-bold text-[#24142F]">
                            {n.author_id}
                          </span>
                          <span>
                            {new Date(n.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-sm text-[#191820]">{n.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Immutable Audit History Timeline */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#24142F] flex items-center gap-2">
                    <History className="w-4 h-4 text-[#D98216]" />
                    <span>Status &amp; Audit History (Immutable)</span>
                  </h3>
                </div>

                {/* Incident Audit Filters */}
                <div className="grid gap-2 sm:grid-cols-5">
                  <input
                    type="text"
                    value={histActionFilter}
                    onChange={(e) =>
                      setHistActionFilter(e.target.value.toUpperCase())
                    }
                    placeholder="Filter action..."
                    className="rounded-lg border border-[#E7DCC8] px-2.5 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={histActorFilter}
                    onChange={(e) => setHistActorFilter(e.target.value)}
                    placeholder="Filter actor..."
                    className="rounded-lg border border-[#E7DCC8] px-2.5 py-1 text-xs"
                  />
                  <select
                    value={histRoleFilter}
                    onChange={(e) =>
                      setHistRoleFilter(e.target.value as ActorRole | "")
                    }
                    aria-label="Filter history by role"
                    className="rounded-lg border border-[#E7DCC8] bg-white px-2.5 py-1 text-xs"
                  >
                    <option value="">All Roles</option>
                    {ACTOR_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={histFromDate}
                    onChange={(e) => setHistFromDate(e.target.value)}
                    aria-label="History from date"
                    className="rounded-lg border border-[#E7DCC8] px-2.5 py-1 text-xs"
                  />
                  <input
                    type="date"
                    value={histToDate}
                    onChange={(e) => setHistToDate(e.target.value)}
                    aria-label="History to date"
                    className="rounded-lg border border-[#E7DCC8] px-2.5 py-1 text-xs"
                  />
                </div>

                <div className="space-y-2 border-l-2 border-[#D98216]/50 pl-4">
                  {detail.history
                    .filter((h) => {
                      if (
                        histActionFilter &&
                        !h.action.includes(histActionFilter)
                      ) {
                        return false;
                      }
                      if (
                        histActorFilter &&
                        !h.actor_id
                          .toLowerCase()
                          .includes(histActorFilter.toLowerCase())
                      ) {
                        return false;
                      }
                      if (histRoleFilter && h.actor_role !== histRoleFilter) {
                        return false;
                      }
                      if (histFromDate && h.timestamp < histFromDate) {
                        return false;
                      }
                      if (
                        histToDate &&
                        h.timestamp > `${histToDate}T23:59:59.999Z`
                      ) {
                        return false;
                      }
                      return true;
                    })
                    .map((h) => (
                      <div key={h.history_id} className="text-xs space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#24142F]">
                            {h.action}
                          </span>
                          <span className="text-[#756B78]">
                            {h.previous_value && h.new_value
                              ? `${h.previous_value} → ${h.new_value}`
                              : `${h.previous_status} → ${h.new_status}`}
                          </span>
                          <span className="rounded bg-[#24142F] px-1.5 py-0.5 text-[10px] font-bold text-[#F5A623]">
                            {h.actor_role}
                          </span>
                          <span className="rounded bg-[#FFF8ED] border border-[#E7DCC8] px-1.5 py-0.5 text-[10px] font-medium text-[#24142F]">
                            {h.actor_id}
                          </span>
                        </div>
                        {h.reason && (
                          <div className="text-[#E65C52]">
                            Reason: {h.reason}
                          </div>
                        )}
                        {h.note && (
                          <div className="text-[#191820]">Note: {h.note}</div>
                        )}
                        <div className="text-[11px] text-[#756B78]">
                          {new Date(h.timestamp).toLocaleString()} ·{" "}
                          <code>{h.history_id}</code>
                          {h.assignment_id
                            ? ` · Assignment: ${h.assignment_id}`
                            : ""}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
