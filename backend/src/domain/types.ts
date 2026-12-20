export const USER_ROLES = ["Administrator", "Coordinator", "Responder"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const INCIDENT_CATEGORIES = [
  "MEDICAL",
  "CROWDING",
  "BLOCKED_ROUTE",
  "SECURITY",
  "FACILITY",
  "LOST_ITEM",
  "OTHER",
] as const;
export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export const INCIDENT_STATUSES = [
  "RECEIVED",
  "UNDER_REVIEW",
  "VERIFIED",
  "ASSIGNED",
  "IN_PROGRESS",
  "RESOLVED",
  "REJECTED",
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const CONFIDENCE_BANDS = ["LOW", "MEDIUM", "HIGH"] as const;
export type ConfidenceBand = (typeof CONFIDENCE_BANDS)[number];

export const ZONE_TYPES = ["STANDARD", "MEDICAL_AID", "EMERGENCY_EXIT"] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

export const EVENT_STATUSES = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const RESPONDER_STATUSES = ["AVAILABLE", "BUSY", "OFF_DUTY"] as const;
export type ResponderStatus = (typeof RESPONDER_STATUSES)[number];

export const ASSIGNMENT_STATUSES = [
  "ASSIGNED",
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "COMPLETION_SUBMITTED",
  "CLOSED",
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const PUBLIC_STATUS_LABELS: Record<IncidentStatus, string> = {
  RECEIVED: "Received",
  UNDER_REVIEW: "Under review",
  VERIFIED: "Verified",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  REJECTED: "Closed",
};

export interface EventRecord {
  event_id: string;
  name: string;
  description: string;
  venue: string;
  start_at: string;
  end_at: string;
  timezone: string;
  status: EventStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ZoneRecord {
  zone_id: string;
  event_id: string;
  name: string;
  description: string;
  zone_type: ZoneType;
  map_position?: { x: number; y: number };
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReportRecord {
  report_id: string;
  event_id: string;
  zone_id: string;
  preselected_zone_id?: string;
  original_text: string;
  category: IncidentCategory;
  anonymous: boolean;
  consent_acknowledged: boolean;
  media_keys: string[];
  client_submission_id?: string;
  server_received_at: string;
  submission_status: "RECEIVED";
  reference_code: string;
  reporter_reference_hash: string;
}

export interface IncidentRecord {
  incident_id: string;
  event_id: string;
  category: IncidentCategory;
  summary: string;
  priority: Priority;
  status: IncidentStatus;
  zone_id: string;
  reference_code: string;
  primary_report_id: string;
  reporter_reference_hash?: string;
  verified_by?: string;
  verified_at?: string;
  rejection_reason?: string;
  created_at: string;
  updated_at: string;
  version: number;
}

export const ACTOR_ROLES = [
  "PUBLIC",
  "COORDINATOR",
  "RESPONDER",
  "SYSTEM",
] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export interface IncidentHistoryRecord {
  history_id: string;
  incident_id: string;
  event_id: string;
  assignment_id?: string;
  previous_status: IncidentStatus;
  new_status: IncidentStatus;
  previous_value?: string;
  new_value?: string;
  action: string;
  actor_id: string;
  actor_role: ActorRole;
  actor_mode: "local_dev" | "cognito" | "public";
  timestamp: string;
  reason?: string;
  note?: string;
}

export interface CoordinatorNoteRecord {
  note_id: string;
  incident_id: string;
  event_id: string;
  author_id: string;
  actor_mode: "local_dev" | "cognito";
  text: string;
  created_at: string;
}

export interface ReportIncidentLink {
  incident_id: string;
  report_id: string;
  relationship_type: "PRIMARY" | "RELATED" | "DUPLICATE";
  created_at: string;
}

export type IncidentLinkRelationship = "RELATED" | "DUPLICATE";
export type IncidentLinkAction = IncidentLinkRelationship | "SEPARATE";

export interface IncidentLinkRecord {
  incident_id: string;
  target_incident_id: string;
  event_id: string;
  relationship_type: IncidentLinkRelationship;
  created_by: string;
  created_at: string;
  note?: string;
}

export interface SeparatedIncidentRecord {
  incident_id: string;
  target_incident_id: string;
  event_id: string;
  created_by: string;
  created_at: string;
  note?: string;
}

export interface LinkedIncidentSummary {
  incident_id: string;
  reference_code: string;
  category: IncidentCategory;
  priority: Priority;
  status: IncidentStatus;
  zone_id: string;
  zone_name?: string;
  summary: string;
  relationship_type: IncidentLinkRelationship;
  created_at: string;
  created_by: string;
  note?: string;
}

export interface RelatedIncidentCandidate {
  incident_id: string;
  reference_code: string;
  category: IncidentCategory;
  priority: Priority;
  status: IncidentStatus;
  zone_id: string;
  zone_name?: string;
  summary: string;
  created_at: string;
  score: number;
  suggested_relationship: IncidentLinkRelationship;
  reasons: string[];
}

export interface UserProfileRecord {
  user_id: string;
  cognito_subject: string;
  email: string;
  display_name: string;
  role: "EVENT_ADMIN" | "COORDINATOR" | "RESPONDER";
  assigned_event_ids: string[];
  responder_id?: string;
  status: "ACTIVE" | "DISABLED";
  created_at: string;
  updated_at: string;
}

export interface ReferenceLookupRecord {
  reference_hash: string;
  report_id: string;
  event_id: string;
  incident_id: string;
  public_status: string;
  updated_at: string;
}

export interface ResponderRecord {
  responder_id: string;
  event_id: string;
  name: string;
  contact: string;
  status: ResponderStatus;
  active_assignment_id: string | null;
  active_incident_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssignmentRecord {
  assignment_id: string;
  incident_id: string;
  event_id: string;
  responder_id: string;
  responder_name: string;
  status: AssignmentStatus;
  assigned_by: string;
  assigned_at: string;
  acknowledgement_deadline: string;
  acknowledged_at?: string;
  started_at?: string;
  completion_submitted_at?: string;
  resolution_notes?: string;
  closed_at?: string;
  reviewed_by?: string;
  review_decision?: "APPROVE" | "REJECT";
  review_note?: string;
}

export interface IncidentListItem extends Omit<IncidentRecord, "reporter_reference_hash"> {
  zone_name: string;
  ai_status: AiAnalysisStatus | "NONE";
  ai_review_status?: AiReviewStatus;
  ai_is_mock?: boolean;
}

export interface ResponderAssignmentView {
  assignment: AssignmentRecord;
  is_overdue: boolean;
  event_name: string;
  incident: Omit<IncidentRecord, "reporter_reference_hash">;
  zone: ZoneRecord | null;
  original_description: string;
}

export type AiAnalysisStatus = "PENDING" | "COMPLETED" | "FAILED";
export type AiReviewStatus = "PENDING_REVIEW" | "ACCEPTED" | "MODIFIED" | "REJECTED";

export interface AiStructuredSuggestion {
  suggested_category: IncidentCategory;
  summary: string;
  suggested_urgency: Priority;
  confidence_score?: number;
  recommended_attention?: string;
  keywords?: string[];
  location_clues: string[];
  missing_information: string[];
  language_detected: string;
  confidence_band: ConfidenceBand;
  explanation: string;
}

export interface AiAnalysisRecord {
  analysis_id: string;
  report_id: string;
  incident_id: string;
  event_id: string;
  status: AiAnalysisStatus;
  provider: "bedrock" | "mock";
  is_mock: boolean;
  model_id: string;
  processed_at: string;
  structured?: AiStructuredSuggestion;
  error_message?: string;
  review_status: AiReviewStatus;
  reviewed_by?: string;
  reviewed_at?: string;
  review_note?: string;
}

export interface IncidentDetail {
  incident: Omit<IncidentRecord, "reporter_reference_hash"> & {
    category_overridden?: boolean;
  };
  zone: ZoneRecord | null;
  reports: Array<
    Omit<ReportRecord, "reporter_reference_hash"> & {
      relationship_type: ReportIncidentLink["relationship_type"];
    }
  >;
  notes: CoordinatorNoteRecord[];
  history: IncidentHistoryRecord[];
  assignments: Array<AssignmentRecord & { is_overdue: boolean }>;
  ai_analysis: AiAnalysisRecord | null;
  linked_incidents?: LinkedIncidentSummary[];
  related_candidates?: RelatedIncidentCandidate[];
  media_urls?: Record<string, string>;
}

export interface PublicQrValidationResult {
  valid: true;
  event: {
    event_id: string;
    name: string;
    venue: string;
    timezone: string;
    status: EventStatus;
  };
  preselected_zone_id: string | null;
  zones: Array<{
    zone_id: string;
    name: string;
    description: string;
    zone_type: ZoneType;
  }>;
}

export interface PublicStatusResult {
  reference_code: string;
  public_status: string;
  updated_at: string;
  event_name: string;
}
