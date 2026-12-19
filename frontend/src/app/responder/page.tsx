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
  listResponderAssignments,
  startAssignmentWork,
  submitAssignmentCompletion,
} from "@/lib/api";
import { RequireAuth, useAuth } from "@/lib/auth";
import {
  CATEGORY_LABELS,
  type ResponderAssignmentView,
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

  const [assignments, setAssignments] = useState<ResponderAssignmentView[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [notesByAssignment, setNotesByAssignment] = useState<
    Record<string, string>
  >({});

  const loadAssignments = useCallback(async () => {
    if (!responderId) {
      setAssignments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listResponderAssignments(responderId);
      setAssignments(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load assignments"
      );
    } finally {
      setLoading(false);
    }
  }, [responderId]);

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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <UserCheck className="w-6 h-6 text-indigo-600" />
            <span>Responder Dashboard</span>
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Signed in as <strong>{user?.display_name}</strong> (
            <code>{responderId || "unlinked"}</code>). Showing only your
            assigned incidents.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-medium text-amber-900">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
            <span>
              {user?.auth_mode === "local_dev" ? "LOCAL_DEV Auth" : "Cognito"}
            </span>
          </span>
          <button
            type="button"
            onClick={loadAssignments}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          <span>Loading your assignments...</span>
        </div>
      ) : assignments.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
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
                className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-indigo-700">
                        {incident.reference_code}
                      </span>
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                        {incident.priority}
                      </span>
                      <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                        Assignment: {assignment.status}
                      </span>
                      {is_overdue && (
                        <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white">
                          OVERDUE ACKNOWLEDGEMENT
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 mt-1">
                      {CATEGORY_LABELS[incident.category]}
                    </h2>
                  </div>

                  <div className="text-right text-xs text-slate-500 space-y-1">
                    <div className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>
                        Zone:{" "}
                        <strong className="text-slate-800">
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

                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-sm text-slate-800">
                  {original_description}
                </div>

                {assignment.review_decision === "REJECT" &&
                  assignment.review_note && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                      <strong>Coordinator Rework Requested:</strong>{" "}
                      {assignment.review_note}
                    </div>
                  )}

                {assignment.status === "ASSIGNED" && (
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => handleAcknowledge(assignment.assignment_id)}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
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
                    className="inline-flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                  >
                    <Play className="w-4 h-4" />
                    <span>Start Work (Mark IN_PROGRESS)</span>
                  </button>
                )}

                {assignment.status === "IN_PROGRESS" && (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <label className="block text-xs font-semibold text-slate-700">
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
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() =>
                        handleSubmitCompletion(assignment.assignment_id)
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                      <span>Submit Completion for Coordinator Review</span>
                    </button>
                  </div>
                )}

                {assignment.status === "COMPLETION_SUBMITTED" && (
                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-4 py-3 text-xs text-indigo-900">
                    <strong>Awaiting Coordinator Approval:</strong>{" "}
                    {assignment.resolution_notes}
                  </div>
                )}

                {assignment.status === "CLOSED" && (
                  <div className="rounded-lg bg-slate-100 border border-slate-200 px-4 py-2.5 text-xs text-slate-700">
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
