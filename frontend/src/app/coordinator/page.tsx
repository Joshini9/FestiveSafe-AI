"use client";

import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Filter,
  History,
  Loader2,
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
  type IncidentListItem,
  type IncidentStatus,
  type Priority,
  type ResponderRecord,
  type ZoneRecord,
} from "@/lib/types";

const STATUS_BADGE: Record<IncidentStatus, string> = {
  RECEIVED: "bg-slate-100 text-slate-800 border-slate-200",
  UNDER_REVIEW: "bg-amber-50 text-amber-800 border-amber-200",
  VERIFIED: "bg-indigo-50 text-indigo-800 border-indigo-200",
  ASSIGNED: "bg-blue-50 text-blue-800 border-blue-200",
  IN_PROGRESS: "bg-purple-50 text-purple-800 border-purple-200",
  RESOLVED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-800 border-rose-200",
};

const PRIORITY_BADGE: Record<Priority, string> = {
  LOW: "bg-slate-100 text-slate-700",
  MEDIUM: "bg-amber-100 text-amber-900",
  HIGH: "bg-orange-100 text-orange-900",
  CRITICAL: "bg-rose-100 text-rose-900",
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

  // Phase 2C Audit states
  const [viewMode, setViewMode] = useState<"queue" | "audit">("queue");
  const [histActionFilter, setHistActionFilter] = useState("");
  const [histActorFilter, setHistActorFilter] = useState("");
  const [histFromDate, setHistFromDate] = useState("");
  const [histToDate, setHistToDate] = useState("");

  const [eventAudit, setEventAudit] = useState<IncidentHistoryRecord[]>([]);
  const [loadingEventAudit, setLoadingEventAudit] = useState(false);
  const [auditAction, setAuditAction] = useState("");
  const [auditActor, setAuditActor] = useState("");
  const [auditRole, setAuditRole] = useState<ActorRole | "">("");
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
      setDetail(updated);
      setActionSuccess("AI analysis re-run completed.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to retry AI analysis"
      );
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-6 h-6 text-indigo-600" />
            <span>Coordinator Incident Queue</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Inspect incoming reports verbatim, verify or reject incidents, set
            priority, add internal notes, and review full audit history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-medium text-amber-900">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
            <span>
              {user?.display_name ?? "User"} ({user?.role} ·{" "}
              {user?.auth_mode === "local_dev" ? "LOCAL_DEV" : "Cognito"})
            </span>
          </span>
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium focus:border-indigo-500 focus:outline-none"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* View Mode Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setViewMode("queue")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            viewMode === "queue"
              ? "bg-indigo-600 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          <span>Incident Queue</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("audit")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            viewMode === "audit"
              ? "bg-indigo-600 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          <History className="w-4 h-4" />
          <span>Event Audit Log</span>
        </button>
      </div>

      {/* Event Responders Roster Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Users className="w-4 h-4 text-indigo-600" />
            <span>
              Event Responders ({responders.length} total ·{" "}
              {responders.filter((r) => r.status === "AVAILABLE").length}{" "}
              available)
            </span>
          </div>
          {user?.role === "EVENT_ADMIN" && (
            <button
              type="button"
              onClick={() => setShowAddResponder((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : r.status === "BUSY"
                      ? "bg-amber-50 border-amber-200 text-amber-800"
                      : "bg-slate-100 border-slate-200 text-slate-600"
                }`}
              >
                <span className="font-medium">{r.name}</span>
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
            className="pt-2 border-t border-slate-100 flex flex-wrap gap-2"
          >
            <input
              type="text"
              required
              minLength={2}
              value={newRespName}
              onChange={(e) => setNewRespName(e.target.value)}
              placeholder="Responder name (e.g., Vikram Singh)"
              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              required
              minLength={3}
              value={newRespContact}
              onChange={(e) => setNewRespContact(e.target.value)}
              placeholder="Synthetic contact (e.g., Radio Ch-4)"
              className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={actionLoading}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Save Responder
            </button>
          </form>
        )}
      </div>

      {/* Event-Level Audit Log View */}
      {viewMode === "audit" ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm grid gap-3 sm:grid-cols-5">
            <input
              type="text"
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value.toUpperCase())}
              placeholder="Action (e.g. STATUS_CHANGED)"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={auditActor}
              onChange={(e) => setAuditActor(e.target.value)}
              placeholder="Actor ID..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <select
              value={auditRole}
              onChange={(e) => setAuditRole(e.target.value as ActorRole | "")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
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
              value={auditFrom}
              onChange={(e) => setAuditFrom(e.target.value)}
              aria-label="Audit from date"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="date"
              value={auditTo}
              onChange={(e) => setAuditTo(e.target.value)}
              aria-label="Audit to date"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 flex justify-between">
              <span>Event Audit Records ({eventAudit.length})</span>
              <span>Append-Only · Immutable</span>
            </div>
            {loadingEventAudit ? (
              <div className="p-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                <span>Loading event audit log...</span>
              </div>
            ) : eventAudit.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No audit records match the selected filters.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {eventAudit.map((h) => (
                  <div
                    key={h.history_id}
                    className="p-4 text-xs flex flex-wrap items-start justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {h.action}
                        </span>
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {h.actor_role}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          {h.actor_id}
                        </span>
                        {h.previous_value && h.new_value && (
                          <span className="text-slate-600">
                            {h.previous_value} → {h.new_value}
                          </span>
                        )}
                      </div>
                      {h.reason && (
                        <div className="text-rose-700">Reason: {h.reason}</div>
                      )}
                      {h.note && (
                        <div className="text-slate-700">Note: {h.note}</div>
                      )}
                      <div className="text-[11px] text-slate-400">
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
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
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
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm grid gap-3 sm:grid-cols-4">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Search ref or text..."
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as IncidentStatus | "")
          }
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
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
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Categories</option>
          {INCIDENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={zoneFilter}
          onChange={(e) => setZoneFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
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
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{queueError}</span>
        </div>
      )}

      {/* Split Queue & Detail */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Queue List */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 flex justify-between">
            <span>Incidents ({incidents.length})</span>
            <span>Newest First</span>
          </div>

          {loadingQueue ? (
            <div className="p-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Loading queue...</span>
            </div>
          ) : incidents.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No incidents match the current filters. Submit a report via a zone
              QR link to see it appear here.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {incidents.map((inc) => {
                const selected = inc.incident_id === selectedIncidentId;
                return (
                  <button
                    key={inc.incident_id}
                    type="button"
                    onClick={() => setSelectedIncidentId(inc.incident_id)}
                    className={`w-full text-left p-4 transition-colors ${
                      selected
                        ? "bg-indigo-50/70 border-l-4 border-indigo-600"
                        : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-indigo-700">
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
                    <div className="mt-1.5 flex items-center gap-2 text-xs font-medium text-slate-800">
                      <span className="rounded bg-slate-100 text-slate-800 px-1.5 py-0.5">
                        {inc.category}
                      </span>
                      <span className="text-slate-600 truncate">
                        {inc.zone_name}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-700 line-clamp-2">
                      {inc.summary}
                    </p>
                    <div className="mt-2 text-[11px] text-slate-400">
                      {new Date(inc.created_at).toLocaleString()}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detail Pane */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          {loadingDetail ? (
            <div className="py-16 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Loading incident details...</span>
            </div>
          ) : !detail ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Select an incident from the queue to view the original attendee
              report and lifecycle controls.
            </div>
          ) : (
            <div className="space-y-6">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-indigo-700">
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
                    <span className="text-xs text-slate-400">
                      v{detail.incident.version}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 mt-1">
                    {CATEGORY_LABELS[detail.incident.category]}
                  </h2>
                </div>
                <div className="text-right text-xs text-slate-500 space-y-1">
                  <div className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {new Date(detail.incident.created_at).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    Zone:{" "}
                    <strong className="text-slate-700">
                      {detail.zone?.name ?? detail.incident.zone_id}
                    </strong>
                  </div>
                </div>
              </div>

              {actionError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}
              {actionSuccess && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{actionSuccess}</span>
                </div>
              )}

              {detail.incident.rejection_reason && (
                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3.5 text-sm text-rose-900">
                  <strong>Rejection Reason:</strong>{" "}
                  {detail.incident.rejection_reason}
                </div>
              )}

              {/* Lifecycle & Priority Controls */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Lifecycle Actions (Next Valid Transitions)
                  </span>
                  {actionLoading && (
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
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
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                          nextStatus === "VERIFIED"
                            ? "bg-indigo-600 text-white hover:bg-indigo-700"
                            : nextStatus === "RESOLVED"
                              ? "bg-emerald-600 text-white hover:bg-emerald-700"
                              : "bg-white border border-slate-300 text-slate-800 hover:bg-slate-100"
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
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject Incident</span>
                    </button>
                  )}
                </div>

                {/* Rejection Confirmation Box */}
                {rejectModalOpen && (
                  <div className="rounded-lg border border-rose-300 bg-white p-4 space-y-3">
                    <div className="text-sm font-semibold text-rose-900">
                      Confirm Incident Rejection
                    </div>
                    <p className="text-xs text-slate-600">
                      Please provide a clear reason (at least 5 characters). This
                      will be recorded in the immutable audit log and kept
                      internal.
                    </p>
                    <textarea
                      rows={2}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="e.g., Duplicate report or false alarm confirmed on site"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                    />
                    <div className="flex gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setRejectModalOpen(false);
                          setRejectReason("");
                        }}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                )}

                {/* Priority Selector */}
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-3">
                  <label className="text-xs font-semibold text-slate-700">
                    Priority:
                  </label>
                  <select
                    value={selectedPriority}
                    onChange={(e) =>
                      setSelectedPriority(e.target.value as Priority)
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium focus:border-indigo-500 focus:outline-none"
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
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    Update Priority
                  </button>
                </div>
              </div>

              {/* Responder Assignment & Completion Review */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-indigo-600" />
                  <span>Responder Assignment</span>
                </h3>

                {(() => {
                  const activeAsgn = detail.assignments.find(
                    (a) => a.status !== "CLOSED"
                  );
                  return (
                    <>
                      {activeAsgn ? (
                        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 text-sm">
                              {activeAsgn.responder_name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {activeAsgn.is_overdue && (
                                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  OVERDUE ACK
                                </span>
                              )}
                              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                                {activeAsgn.status}
                              </span>
                            </div>
                          </div>
                          <div className="text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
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
                            <div className="mt-3 rounded-lg border border-emerald-300 bg-white p-3 space-y-3">
                              <div className="text-xs font-semibold text-emerald-900">
                                Responder Submitted Completion for Review
                              </div>
                              <p className="text-sm text-slate-800 bg-slate-50 rounded p-2.5 border border-slate-200">
                                {activeAsgn.resolution_notes}
                              </p>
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
                                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  Approve &amp; Mark RESOLVED
                                </button>
                                <button
                                  type="button"
                                  disabled={actionLoading}
                                  onClick={() => setShowReviewReject(true)}
                                  className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                                >
                                  Request Rework
                                </button>
                              </div>
                              {showReviewReject && (
                                <div className="space-y-2 pt-2 border-t border-slate-100">
                                  <input
                                    type="text"
                                    value={reviewRejectNote}
                                    onChange={(e) =>
                                      setReviewRejectNote(e.target.value)
                                    }
                                    placeholder="Reason for requesting rework (min 5 chars)..."
                                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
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
                                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                                  >
                                    Confirm Rework Request
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500">
                          No active responder assigned.
                        </p>
                      )}

                      {(detail.incident.status === "VERIFIED" ||
                        detail.incident.status === "ASSIGNED" ||
                        detail.incident.status === "IN_PROGRESS") && (
                        <form
                          onSubmit={handleAssignResponder}
                          className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
                        >
                          <select
                            value={selectedResponderId}
                            onChange={(e) =>
                              setSelectedResponderId(e.target.value)
                            }
                            className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium focus:border-indigo-500 focus:outline-none"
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
                          <label className="text-xs text-slate-600 flex items-center gap-1">
                            <span>Ack (min):</span>
                            <input
                              type="number"
                              min={1}
                              max={1440}
                              value={ackMinutes}
                              onChange={(e) =>
                                setAckMinutes(Number(e.target.value) || 10)
                              }
                              className="w-16 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={actionLoading || !selectedResponderId}
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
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
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  <span>Original Attendee Report (Preserved Verbatim)</span>
                </h3>

                {detail.reports.map((rep) => (
                  <div
                    key={rep.report_id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>
                          {rep.anonymous ? "Anonymous Attendee" : "Identified"}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>
                          Received:{" "}
                          {new Date(rep.server_received_at).toLocaleString()}
                        </span>
                      </span>
                    </div>

                    <p className="text-sm text-slate-900 whitespace-pre-wrap bg-white rounded-lg border border-slate-200 p-3.5">
                      {rep.original_text}
                    </p>

                    {rep.media_keys.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-medium text-slate-600">
                          Attached Photographs ({rep.media_keys.length})
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {rep.media_keys.map((key) => (
                            <a
                              key={key}
                              href={getLocalMediaPreviewUrl(key)}
                              target="_blank"
                              rel="noreferrer"
                              className="block rounded-lg overflow-hidden border border-slate-200 bg-white"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={getLocalMediaPreviewUrl(key)}
                                alt="Incident evidence"
                                className="w-full h-28 object-cover"
                              />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Phase 2E: AI Incident Analysis (Separate from Original Report) */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    <span>AI Structuring Assistant (Advisory Only)</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    {detail.ai_analysis && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          detail.ai_analysis.is_mock
                            ? "bg-amber-100 text-amber-900 border border-amber-300"
                            : "bg-indigo-100 text-indigo-900 border border-indigo-300"
                        }`}
                      >
                        {detail.ai_analysis.is_mock
                          ? "MOCK AI (Local Dev — Not Bedrock)"
                          : `Bedrock (${detail.ai_analysis.model_id})`}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleRetryAi}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Retry AI Analysis
                    </button>
                  </div>
                </div>

                {!detail.ai_analysis ? (
                  <p className="text-xs text-slate-600">
                    No AI analysis recorded for this incident. Click &quot;Retry AI
                    Analysis&quot; to generate advisory suggestions, or process
                    manually.
                  </p>
                ) : detail.ai_analysis.status !== "COMPLETED" ||
                  !detail.ai_analysis.structured ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <strong>AI Analysis {detail.ai_analysis.status}:</strong>{" "}
                    {detail.ai_analysis.error_message ||
                      "AI service unavailable. You can process this incident manually or retry."}
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-semibold text-slate-800">
                        Suggested: {detail.ai_analysis.structured.suggested_category}
                      </span>
                      <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-semibold text-slate-800">
                        Urgency: {detail.ai_analysis.structured.suggested_urgency}
                      </span>
                      <span className="rounded bg-white border border-slate-200 px-2 py-0.5 font-semibold text-slate-700">
                        Confidence: {detail.ai_analysis.structured.confidence_band}
                      </span>
                      <span className="rounded bg-white border border-slate-200 px-2 py-0.5 text-slate-700">
                        Lang: {detail.ai_analysis.structured.language_detected}
                      </span>
                      <span className="rounded-full bg-slate-900 text-white px-2.5 py-0.5 text-[10px] font-bold">
                        Review: {detail.ai_analysis.review_status}
                      </span>
                    </div>

                    <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5">
                      <div className="text-slate-900 font-medium">
                        {detail.ai_analysis.structured.summary}
                      </div>
                      <div className="text-slate-600">
                        <strong>Explanation:</strong>{" "}
                        {detail.ai_analysis.structured.explanation}
                      </div>
                      {detail.ai_analysis.structured.location_clues.length > 0 && (
                        <div className="text-slate-600">
                          <strong>Location Clues:</strong>{" "}
                          {detail.ai_analysis.structured.location_clues.join(" · ")}
                        </div>
                      )}
                      {detail.ai_analysis.structured.missing_information.length >
                        0 && (
                        <div className="text-slate-600">
                          <strong>Missing Info:</strong>{" "}
                          {detail.ai_analysis.structured.missing_information.join(
                            " · "
                          )}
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
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                          >
                            Accept AI Suggestions
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => setShowAiModify((p) => !p)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Modify &amp; Apply
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={() => handleReviewAi("REJECT")}
                            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                          >
                            Reject AI Suggestions
                          </button>
                        </div>

                        {showAiModify && (
                          <div className="rounded-lg border border-slate-200 bg-white p-3 grid gap-2 sm:grid-cols-3">
                            <select
                              value={aiModCategory}
                              onChange={(e) =>
                                setAiModCategory(
                                  e.target.value as IncidentCategory
                                )
                              }
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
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
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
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
                              className="rounded bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                            >
                              Save Modified
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Internal Coordinator Notes */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <MessageSquarePlus className="w-4 h-4 text-indigo-600" />
                  <span>
                    Internal Coordinator Notes (Never Exposed Publicly)
                  </span>
                </h3>

                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    type="text"
                    minLength={2}
                    maxLength={1000}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add internal coordination note..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={actionLoading || noteInput.trim().length < 2}
                    className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Add Note
                  </button>
                </form>

                {detail.notes.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No internal notes recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.notes.map((n) => (
                      <div
                        key={n.note_id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1"
                      >
                        <div className="flex justify-between text-slate-500">
                          <span className="font-semibold text-slate-700">
                            {n.author_id}
                          </span>
                          <span>
                            {new Date(n.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-sm text-slate-800">{n.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Immutable Audit History Timeline */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <History className="w-4 h-4 text-indigo-600" />
                    <span>Status &amp; Audit History (Immutable)</span>
                  </h3>
                </div>

                {/* Incident Audit Filters */}
                <div className="grid gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    value={histActionFilter}
                    onChange={(e) =>
                      setHistActionFilter(e.target.value.toUpperCase())
                    }
                    placeholder="Filter action..."
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={histActorFilter}
                    onChange={(e) => setHistActorFilter(e.target.value)}
                    placeholder="Filter actor..."
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                  />
                  <input
                    type="date"
                    value={histFromDate}
                    onChange={(e) => setHistFromDate(e.target.value)}
                    aria-label="History from date"
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                  />
                  <input
                    type="date"
                    value={histToDate}
                    onChange={(e) => setHistToDate(e.target.value)}
                    aria-label="History to date"
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                  />
                </div>

                <div className="space-y-2 border-l-2 border-slate-200 pl-4">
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
                          <span className="font-semibold text-slate-900">
                            {h.action}
                          </span>
                          <span className="text-slate-600">
                            {h.previous_value && h.new_value
                              ? `${h.previous_value} → ${h.new_value}`
                              : `${h.previous_status} → ${h.new_status}`}
                          </span>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {h.actor_role}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {h.actor_id}
                          </span>
                        </div>
                        {h.reason && (
                          <div className="text-rose-700">
                            Reason: {h.reason}
                          </div>
                        )}
                        {h.note && (
                          <div className="text-slate-700">Note: {h.note}</div>
                        )}
                        <div className="text-[11px] text-slate-400">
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
