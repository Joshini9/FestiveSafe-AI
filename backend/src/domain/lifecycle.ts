import type { IncidentStatus } from "./types.js";

const ALLOWED_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  RECEIVED: ["UNDER_REVIEW", "VERIFIED", "IN_PROGRESS", "REJECTED"],
  UNDER_REVIEW: ["VERIFIED", "REJECTED"],
  VERIFIED: ["ASSIGNED", "IN_PROGRESS", "REJECTED"],
  ASSIGNED: ["IN_PROGRESS", "VERIFIED", "REJECTED"],
  IN_PROGRESS: ["RESOLVED", "ASSIGNED"],
  RESOLVED: ["UNDER_REVIEW"],
  REJECTED: ["UNDER_REVIEW"],
};

export function canTransitionStatus(
  from: IncidentStatus,
  to: IncidentStatus
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function getAllowedNextStatuses(
  from: IncidentStatus
): readonly IncidentStatus[] {
  return ALLOWED_TRANSITIONS[from];
}
