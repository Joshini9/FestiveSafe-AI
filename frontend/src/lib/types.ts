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

export const CATEGORY_LABELS: Record<IncidentCategory, string> = {
  MEDICAL: "Medical Emergency / First Aid",
  CROWDING: "Overcrowding / Bottleneck",
  BLOCKED_ROUTE: "Blocked Exit / Route",
  SECURITY: "Security / Safety Concern",
  FACILITY: "Facility / Lighting / Hazard",
  LOST_ITEM: "Lost Person / Item",
  OTHER: "Other Safety Issue",
};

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

export const ZONE_TYPES = ["STANDARD", "MEDICAL_AID", "EMERGENCY_EXIT"] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

export const EVENT_STATUSES = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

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

export interface GeneratedQrResponse {
  token: string;
  event_id: string;
  zone_id: string | null;
  report_url: string;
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

export interface PublicReportConfirmation {
  reference_code: string;
  server_received_at: string;
  event_name: string;
  zone_name: string;
  public_status: string;
  deduplicated?: boolean;
}

export interface PublicStatusResult {
  reference_code: string;
  public_status: string;
  updated_at: string;
  event_name: string;
}

export interface IncidentListItem {
  incident_id: string;
  event_id: string;
  category: IncidentCategory;
  summary: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: IncidentStatus;
  zone_id: string;
  zone_name: string;
  reference_code: string;
  primary_report_id: string;
  created_at: string;
  updated_at: string;
  version: number;
  ai_status?: "PENDING" | "COMPLETED" | "FAILED" | "NONE";
  ai_review_status?: "PENDING_REVIEW" | "ACCEPTED" | "MODIFIED" | "REJECTED";
  ai_is_mock?: boolean;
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

export interface ResponderAssignmentView {
  assignment: AssignmentRecord;
  is_overdue: boolean;
  event_name?: string;
  incident: Omit<IncidentListItem, "zone_name">;
  zone: ZoneRecord | null;
  original_description: string;
}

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
  confidence_band: "LOW" | "MEDIUM" | "HIGH";
  explanation: string;
}

export interface AiAnalysisRecord {
  analysis_id: string;
  report_id: string;
  incident_id: string;
  event_id: string;
  status: "PENDING" | "COMPLETED" | "FAILED";
  provider: "bedrock" | "mock";
  is_mock: boolean;
  model_id: string;
  processed_at: string;
  structured?: AiStructuredSuggestion;
  error_message?: string;
  review_status: "PENDING_REVIEW" | "ACCEPTED" | "MODIFIED" | "REJECTED";
  reviewed_by?: string;
  reviewed_at?: string;
  review_note?: string;
}

export type IncidentLinkRelationship = "RELATED" | "DUPLICATE";
export type IncidentLinkAction = IncidentLinkRelationship | "SEPARATE";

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

export interface IncidentDetail {
  incident: Omit<IncidentListItem, "zone_name"> & {
    verified_by?: string;
    verified_at?: string;
    rejection_reason?: string;
  };
  zone: ZoneRecord | null;
  reports: Array<{
    report_id: string;
    event_id: string;
    zone_id: string;
    preselected_zone_id?: string;
    original_text: string;
    category: IncidentCategory;
    anonymous: boolean;
    consent_acknowledged: boolean;
    media_keys: string[];
    server_received_at: string;
    submission_status: "RECEIVED";
    reference_code: string;
    relationship_type: "PRIMARY" | "RELATED" | "DUPLICATE";
  }>;
  notes: CoordinatorNoteRecord[];
  history: IncidentHistoryRecord[];
  assignments: Array<AssignmentRecord & { is_overdue: boolean }>;
  ai_analysis: AiAnalysisRecord | null;
  linked_incidents?: LinkedIncidentSummary[];
  related_candidates?: RelatedIncidentCandidate[];
  media_urls?: Record<string, string>;
  allowed_next_statuses: IncidentStatus[];
}

export interface EventMemberOption {
  user_id: string;
  email: string;
  display_name: string;
  role: AuthenticatedRole;
  has_access: boolean;
}

export interface HealthResponse {
  status: string;
  service: string;
  persistenceMode: "local" | "dynamodb";
  region: string;
  timestamp: string;
}

export type AuthenticatedRole = "EVENT_ADMIN" | "COORDINATOR" | "RESPONDER";

export interface AuthUser {
  user_id: string;
  email?: string;
  display_name: string;
  role: AuthenticatedRole;
  assigned_event_ids: string[];
  responder_id?: string;
  auth_mode: "cognito" | "local_dev";
}

export interface LocalDevUserOption {
  user_id: string;
  email: string;
  display_name: string;
  role: AuthenticatedRole;
  assigned_event_ids: string[];
  responder_id?: string;
}
