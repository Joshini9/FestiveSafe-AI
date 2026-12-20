"use client";

import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  acknowledgeAssignment,
  getResponderDashboard,
  getResponderIncidents,
  startAssignmentWork,
  submitAssignmentCompletion,
  transitionIncidentStatus,
} from "@/lib/api";
import { RequireAuth, useAuth } from "@/lib/auth";
import {
  CATEGORY_LABELS,
  type IncidentDetail,
  type IncidentStatus,
  type ResponderAssignmentView,
  type ResponderRecord,
} from "@/lib/types";

export default function ResponderDashboardPage() {
  return (
    <RequireAuth allowedRoles={["RESPONDER"]}>
      <ResponderDashboardInner />
    </RequireAuth>
  );
}

function ResponderDashboardInner() {
  const { user } = useAuth();
  const responderId = user?.responder_id ?? "";

  const [responder, setResponder] = useState<ResponderRecord | null>(null);
  const [assignments, setAssignments] = useState<ResponderAssignmentView[]>([]);
  const [incidents, setIncidents] = useState<Array<IncidentDetail & { event_name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [notesByAssignment, setNotesByAssignment] = useState<
    Record<string, string>
  >({});

  const loadAssignments = useCallback(async () => {
    if (!responderId) {
      setResponder(null);
      setAssignments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getResponderDashboard(responderId);
      setResponder(data.responder);
      setAssignments(data.assignments);
      setIncidents(await getResponderIncidents(responderId));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load assignments"
      );
    } finally {
      setLoading(false);
    }
  }, [responderId]);

  async function updateIncidentStatus(incidentId: string, status: IncidentStatus, version: number) {
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await transitionIncidentStatus(incidentId, { status, expected_version: version });
      setSuccess(`Report status updated to ${status.replaceAll("_", " ")}.`);
      await loadAssignments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update report status");
    } finally {
      setActionLoading(false);
    }
  }

  useEffect(() => {
    loadAssignments();
  }, [loadAssignments]);

  async function handleAcknowledge(assignmentId: string) {
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await acknowledgeAssignment(assignmentId);
      setSuccess("Assignment acknowledged.");
      await loadAssignments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to acknowledge");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleStartWork(assignmentId: string) {
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await startAssignmentWork(assignmentId);
      setSuccess("Work started — incident status updated to IN_PROGRESS.");
      await loadAssignments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start work");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleSubmitCompletion(assignmentId: string) {
    const notes = (notesByAssignment[assignmentId] ?? "").trim();
    if (notes.length < 5) {
      setError("Please enter resolution notes of at least 5 characters.");
      return;
    }
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await submitAssignmentCompletion(assignmentId, notes);
      setSuccess(
        "Completion submitted for coordinator review. Coordinators must approve before the incident is marked RESOLVED."
      );
      await loadAssignments();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit completion"
      );
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="rounded-2xl bg-[#24142F] p-6 text-[#FFF8ED] shadow-md border border-[#3B234A] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5A623] text-[#191820]">
              <UserCheck className="w-5 h-5" />
            </span>
            <span>Responder Dispatch Portal</span>
          </h1>
          <p className="text-sm text-[#B9A5D8] mt-1">
            Signed in as <strong className="text-[#FFF8ED]">{user?.display_name}</strong> (
            <code className="text-[#F5A623]">{responderId || "unlinked"}</code>). Showing only your
            assigned incidents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {responder && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                responder.status === "AVAILABLE"
                  ? "bg-[#16866A]/25 border-[#16866A] text-[#FFF8ED]"
                  : responder.status === "BUSY"
                    ? "bg-[#F5A623]/25 border-[#F5A623] text-[#F5A623]"
                    : "bg-[#191820] border-[#B9A5D8]/40 text-[#B9A5D8]"
              }`}
            >
              Availability: {responder.status}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#321D40] border border-[#B9A5D8]/30 px-3 py-1 text-xs font-medium text-[#B9A5D8]">
            <ShieldAlert className="w-3.5 h-3.5 text-[#F5A623]" />
            <span>
              {user?.auth_mode === "local_dev" ? "LOCAL_DEV Auth" : "Cognito"}
            </span>
          </span>
          <button
            type="button"
            onClick={loadAssignments}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B9A5D8]/35 bg-[#321D40] px-3 py-2 text-xs font-semibold text-[#FFF8ED] hover:bg-[#3F2650]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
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

      {!loading && incidents.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xl font-bold text-[#24142F]">Reports for Your Events</h2>
          {incidents.map((detail) => {
            const { incident, zone } = detail;
            return (
              <article key={incident.incident_id} className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-[#24142F]">{CATEGORY_LABELS[incident.category]}</h3>
                    <p className="text-sm text-[#756B78]">{detail.event_name} · {zone?.name ?? incident.zone_id}</p>
                  </div>
                  <span className="rounded-full bg-[#24142F] px-3 py-1 text-xs font-bold text-[#F5A623]">
                    {incident.status === "RECEIVED" || incident.status === "UNDER_REVIEW" || incident.status === "VERIFIED" || incident.status === "ASSIGNED" ? "Pending" : incident.status.replaceAll("_", " ")}
                  </span>
                </div>
                {detail.reports.map((report) => (
                  <div key={report.report_id} className="rounded-xl bg-[#FFF8ED] border border-[#E7DCC8] p-3.5 text-sm text-[#191820]">
                    <p>{report.original_text}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {report.media_keys.map((key) => detail.media_urls?.[key] && (
                        <a key={key} href={detail.media_urls[key]} target="_blank" rel="noreferrer">
                          <img src={detail.media_urls[key]} alt="Report attachment" className="h-20 w-20 rounded-lg object-cover" />
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  {incident.status !== "IN_PROGRESS" && incident.status !== "RESOLVED" && incident.status !== "REJECTED" && (
                    <button type="button" disabled={actionLoading} onClick={() => updateIncidentStatus(incident.incident_id, "IN_PROGRESS", incident.version)} className="rounded-xl bg-[#24142F] px-4 py-2 text-sm font-bold text-[#F5A623] disabled:opacity-50">Accept / Mark In Progress</button>
                  )}
                  {incident.status === "IN_PROGRESS" && (
                    <button type="button" disabled={actionLoading} onClick={() => updateIncidentStatus(incident.incident_id, "RESOLVED", incident.version)} className="rounded-xl bg-[#16866A] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Mark Resolved</button>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
          <span>Loading your assignments...</span>
        </div>
      ) : assignments.length === 0 && incidents.length === 0 ? (
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-10 text-center text-sm text-[#756B78] shadow-sm">
          No assignments assigned to you yet.
        </div>
      ) : (
        <div className="space-y-4">
          {assignments.map((view) => {
            const {
              assignment,
              incident,
              zone,
              original_description,
              is_overdue,
            } = view;
            return (
              <div
                key={assignment.assignment_id}
                className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7DCC8] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#24142F]">
                        {incident.reference_code}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-bold ${
                          incident.priority === "CRITICAL" ||
                          incident.priority === "HIGH"
                            ? "bg-[#E65C52]/15 text-[#E65C52]"
                            : "bg-[#F5A623]/20 text-[#24142F]"
                        }`}
                      >
                        {incident.priority}
                      </span>
                      <span className="rounded-full bg-[#24142F] px-2.5 py-0.5 text-xs font-semibold text-[#F5A623]">
                        Assignment: {assignment.status}
                      </span>
                      {is_overdue && (
                        <span className="rounded-full bg-[#E65C52] px-2.5 py-0.5 text-xs font-bold text-white">
                          OVERDUE ACKNOWLEDGEMENT
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-[#24142F] mt-1">
                      {CATEGORY_LABELS[incident.category]}
                    </h2>
                  </div>

                  <div className="text-right text-xs text-[#756B78] space-y-1">
                    {view.event_name && (
                      <div className="font-semibold text-[#24142F]">
                        {view.event_name}
                      </div>
                    )}
                    <div className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#D98216]" />
                      <span>
                        Zone:{" "}
                        <strong className="text-[#24142F]">
                          {zone?.name ?? incident.zone_id}
                        </strong>
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        Ack Deadline:{" "}
                        {new Date(
                          assignment.acknowledgement_deadline
                        ).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FFF8ED] border border-[#E7DCC8] p-3.5 text-sm text-[#191820]">
                  {original_description}
                </div>

                {assignment.review_decision === "REJECT" &&
                  assignment.review_note && (
                    <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 p-3 text-xs text-[#191820]">
                      <strong className="text-[#E65C52]">
                        Coordinator Rework Requested:
                      </strong>{" "}
                      {assignment.review_note}
                    </div>
                  )}

                {assignment.status === "ASSIGNED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleAcknowledge(assignment.assignment_id)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#F5A623] px-4 py-2.5 text-sm font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Acknowledge Assignment</span>
                  </button>
                )}

                {assignment.status === "ACKNOWLEDGED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleStartWork(assignment.assignment_id)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#24142F] px-4 py-2.5 text-sm font-bold text-[#F5A623] hover:bg-[#382148] disabled:opacity-50"
                  >
                    <Play className="w-4 h-4" />
                    <span>Start Work (Mark IN_PROGRESS)</span>
                  </button>
                )}

                {assignment.status === "IN_PROGRESS" && (
                  <div className="space-y-3 pt-2 border-t border-[#E7DCC8]">
                    <label className="block text-xs font-semibold text-[#24142F]">
                      Resolution Notes (submitted for coordinator approval)
                    </label>
                    <textarea
                      rows={2}
                      value={notesByAssignment[assignment.assignment_id] ?? ""}
                      onChange={(e) =>
                        setNotesByAssignment((prev) => ({
                          ...prev,
                          [assignment.assignment_id]: e.target.value,
                        }))
                      }
                      placeholder="Describe actions taken and current zone status (min 5 chars)..."
                      className="w-full rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm text-[#191820] focus:border-[#D98216] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() =>
                        handleSubmitCompletion(assignment.assignment_id)
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-[#16866A] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#126d56] disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                      <span>Submit Completion for Coordinator Review</span>
                    </button>
                  </div>
                )}

                {assignment.status === "COMPLETION_SUBMITTED" && (
                  <div className="rounded-xl bg-[#FFF8ED] border border-[#D98216]/40 px-4 py-3 text-xs text-[#24142F]">
                    <strong>Awaiting Coordinator Approval:</strong>{" "}
                    {assignment.resolution_notes}
                  </div>
                )}

                {assignment.status === "CLOSED" && (
                  <div className="rounded-xl bg-[#16866A]/10 border border-[#16866A]/30 px-4 py-2.5 text-xs text-[#191820]">
                    Assignment closed{" "}
                    {assignment.closed_at
                      ? `on ${new Date(assignment.closed_at).toLocaleString()}`
                      : ""}
                    {assignment.review_note
                      ? ` — ${assignment.review_note}`
                      : ""}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
