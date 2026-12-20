import type { LocalUserRecord } from "../auth/types.js";
import type {
  ActorRole,
  AiAnalysisRecord,
  AssignmentRecord,
  CoordinatorNoteRecord,
  EventRecord,
  EventStatus,
  IncidentCategory,
  IncidentDetail,
  IncidentHistoryRecord,
  IncidentLinkAction,
  IncidentRecord,
  IncidentStatus,
  Priority,
  PublicStatusResult,
  ReportRecord,
  ResponderAssignmentView,
  ResponderRecord,
  ResponderStatus,
  UserProfileRecord,
  ZoneRecord,
  ZoneType,
} from "../domain/types.js";

export class VersionConflictError extends Error {
  constructor(message = "Incident was modified concurrently. Please refresh and retry.") {
    super(message);
    this.name = "VersionConflictError";
  }
}

export class InvalidTransitionError extends Error {
  constructor(from: IncidentStatus, to: IncidentStatus) {
    super(`Transition from ${from} to ${to} is not allowed`);
    this.name = "InvalidTransitionError";
  }
}

export class DomainRuleError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DomainRuleError";
    this.code = code;
  }
}

export function isAssignmentOverdue(
  assignment: Pick<AssignmentRecord, "status" | "acknowledgement_deadline">,
  nowMs = Date.now()
): boolean {
  return (
    assignment.status === "ASSIGNED" &&
    nowMs > Date.parse(assignment.acknowledgement_deadline)
  );
}

export interface CreateEventInput {
  name: string;
  description: string;
  venue: string;
  start_at: string;
  end_at: string;
  timezone: string;
  status: EventStatus;
  created_by: string;
}

export interface UpdateEventInput {
  name?: string;
  description?: string;
  venue?: string;
  start_at?: string;
  end_at?: string;
  timezone?: string;
  status?: EventStatus;
}

export interface CreateZoneInput {
  name: string;
  description: string;
  zone_type: ZoneType;
  map_position?: { x: number; y: number };
  is_active: boolean;
}

export interface UpdateZoneInput {
  name?: string;
  description?: string;
  zone_type?: ZoneType;
  map_position?: { x: number; y: number };
  is_active?: boolean;
}

export interface CreateReportAndIncidentInput {
  event_id: string;
  zone_id: string;
  preselected_zone_id?: string;
  original_text: string;
  category: IncidentCategory;
  anonymous: boolean;
  consent_acknowledged: boolean;
  media_keys: string[];
  client_submission_id?: string;
  reference_code: string;
  reporter_reference_hash: string;
}

export interface CreateReportAndIncidentResult {
  report: ReportRecord;
  incident: IncidentRecord;
  deduplicated?: boolean;
}

export interface ListIncidentsFilters {
  status?: IncidentStatus;
  category?: IncidentCategory;
  priority?: Priority;
  zone_id?: string;
  search?: string;
}

export interface ListAuditFilters {
  action?: string;
  actor_id?: string;
  actor_role?: ActorRole;
  incident_id?: string;
  from?: string;
  to?: string;
}

export interface TransitionIncidentStatusInput {
  incident_id: string;
  new_status: IncidentStatus;
  expected_version: number;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
  reason?: string;
  note?: string;
}

export interface UpdateIncidentPriorityInput {
  incident_id: string;
  priority: Priority;
  expected_version: number;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
  note?: string;
}

export interface AddCoordinatorNoteInput {
  incident_id: string;
  note: string;
  expected_version: number;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
}

export interface CreateResponderInput {
  name: string;
  contact: string;
  status: ResponderStatus;
}

export interface AssignIncidentInput {
  incident_id: string;
  responder_id: string;
  expected_version: number;
  acknowledgement_deadline_minutes: number;
  acknowledgement_deadline_iso?: string;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
  note?: string;
}

export interface ReviewCompletionInput {
  incident_id: string;
  assignment_id: string;
  decision: "APPROVE" | "REJECT";
  expected_version: number;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
  note?: string;
}

export interface ReviewAiAnalysisInput {
  incident_id: string;
  decision: "ACCEPT" | "MODIFY" | "REJECT";
  expected_version: number;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
  category?: IncidentCategory;
  priority?: Priority;
  note?: string;
}

export interface LinkIncidentInput {
  incident_id: string;
  target_incident_id: string;
  relationship_type: IncidentLinkAction;
  expected_version: number;
  actor_id: string;
  actor_mode: "local_dev" | "cognito";
  note?: string;
}

export interface FestiveSafeRepository {
  readonly mode: "local" | "dynamodb";
  listEvents(): Promise<EventRecord[]>;
  getEvent(eventId: string): Promise<EventRecord | null>;
  createEvent(input: CreateEventInput): Promise<EventRecord>;
  updateEvent(eventId: string, input: UpdateEventInput): Promise<EventRecord | null>;

  listZones(eventId: string): Promise<ZoneRecord[]>;
  getZone(eventId: string, zoneId: string): Promise<ZoneRecord | null>;
  createZone(eventId: string, input: CreateZoneInput): Promise<ZoneRecord>;
  updateZone(
    eventId: string,
    zoneId: string,
    input: UpdateZoneInput
  ): Promise<ZoneRecord | null>;

  createReportAndIncident(
    input: CreateReportAndIncidentInput
  ): Promise<CreateReportAndIncidentResult>;

  listIncidents(
    eventId: string,
    filters?: ListIncidentsFilters
  ): Promise<IncidentRecord[]>;

  getIncidentDetail(
    eventId: string,
    incidentId: string
  ): Promise<IncidentDetail | null>;

  findIncidentDetailById(incidentId: string): Promise<IncidentDetail | null>;

  transitionIncidentStatus(
    input: TransitionIncidentStatusInput
  ): Promise<IncidentDetail | null>;

  updateIncidentPriority(
    input: UpdateIncidentPriorityInput
  ): Promise<IncidentDetail | null>;

  addCoordinatorNote(
    input: AddCoordinatorNoteInput
  ): Promise<{ note: CoordinatorNoteRecord; history: IncidentHistoryRecord; detail: IncidentDetail } | null>;

  // Phase 2B: Responder Management & Assignments
  listResponders(eventId: string): Promise<ResponderRecord[]>;
  getResponder(responderId: string): Promise<ResponderRecord | null>;
  createResponder(
    eventId: string,
    input: CreateResponderInput
  ): Promise<ResponderRecord>;
  updateResponderStatus(
    responderId: string,
    status: ResponderStatus
  ): Promise<ResponderRecord | null>;

  assignIncident(input: AssignIncidentInput): Promise<IncidentDetail | null>;
  listResponderAssignments(
    responderId: string
  ): Promise<ResponderAssignmentView[]>;
  acknowledgeAssignment(
    assignmentId: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null>;
  startAssignmentWork(
    assignmentId: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null>;
  submitAssignmentCompletion(
    assignmentId: string,
    resolutionNotes: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null>;
  reviewAssignmentCompletion(
    input: ReviewCompletionInput
  ): Promise<IncidentDetail | null>;

  listEventAuditHistory(
    eventId: string,
    filters?: ListAuditFilters
  ): Promise<IncidentHistoryRecord[]>;

  // Phase 2D: Local dev user directory & event membership
  listLocalUsers(): Promise<LocalUserRecord[]>;
  getLocalUserById(userId: string): Promise<LocalUserRecord | null>;
  grantEventAccessToUser(userId: string, eventId: string): Promise<void>;

  // Phase 2E: Separate AI Analysis Storage & Human Review
  listEventAiAnalyses(eventId: string): Promise<AiAnalysisRecord[]>;
  saveAiAnalysis(
    record: AiAnalysisRecord,
    retryActor?: { actor_id: string; actor_mode: "local_dev" | "cognito" }
  ): Promise<void>;
  reviewAiAnalysis(input: ReviewAiAnalysisInput): Promise<IncidentDetail | null>;

  // Phase 4: Related-Report & Duplicate Linking
  linkOrSeparateIncidents(input: LinkIncidentInput): Promise<IncidentDetail | null>;

  // Cognito / DynamoDB User Profile Lookup
  findUserProfileByCognitoSub(cognitoSub: string): Promise<UserProfileRecord | null>;
  upsertUserProfile(profile: UserProfileRecord): Promise<UserProfileRecord>;

  getPublicStatus(
    referenceHash: string,
    referenceCode: string
  ): Promise<PublicStatusResult | null>;
}
