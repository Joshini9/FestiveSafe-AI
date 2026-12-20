import { randomUUID } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { canTransitionStatus } from "../domain/lifecycle.js";
import { findRelatedIncidentCandidates } from "../domain/similarity.js";
import type { LocalUserRecord } from "../auth/types.js";
import {
  PUBLIC_STATUS_LABELS,
  type AiAnalysisRecord,
  type AssignmentRecord,
  type CoordinatorNoteRecord,
  type EventRecord,
  type IncidentDetail,
  type IncidentHistoryRecord,
  type IncidentLinkRecord,
  type IncidentRecord,
  type IncidentStatus,
  type LinkedIncidentSummary,
  type PublicStatusResult,
  type ReferenceLookupRecord,
  type ReportIncidentLink,
  type ReportRecord,
  type ResponderAssignmentView,
  type ResponderRecord,
  type ResponderStatus,
  type SeparatedIncidentRecord,
  type UserProfileRecord,
  type ZoneRecord,
} from "../domain/types.js";
import {
  DomainRuleError,
  InvalidTransitionError,
  isAssignmentOverdue,
  VersionConflictError,
  type AddCoordinatorNoteInput,
  type AssignIncidentInput,
  type CreateEventInput,
  type CreateReportAndIncidentInput,
  type CreateReportAndIncidentResult,
  type CreateResponderInput,
  type CreateZoneInput,
  type FestiveSafeRepository,
  type LinkIncidentInput,
  type ListAuditFilters,
  type ListIncidentsFilters,
  type ReviewAiAnalysisInput,
  type ReviewCompletionInput,
  type TransitionIncidentStatusInput,
  type UpdateEventInput,
  type UpdateIncidentPriorityInput,
  type UpdateZoneInput,
} from "./repository.js";

interface LocalStoreData {
  events: EventRecord[];
  zones: ZoneRecord[];
  reports: ReportRecord[];
  incidents: IncidentRecord[];
  links: ReportIncidentLink[];
  incident_links: IncidentLinkRecord[];
  separated_incidents: SeparatedIncidentRecord[];
  user_profiles: UserProfileRecord[];
  references: ReferenceLookupRecord[];
  history: IncidentHistoryRecord[];
  notes: CoordinatorNoteRecord[];
  responders: ResponderRecord[];
  assignments: AssignmentRecord[];
  local_users: LocalUserRecord[];
  ai_analyses: AiAnalysisRecord[];
}

function createInitialSeedData(): LocalStoreData {
  const now = new Date().toISOString();
  const eventId = "evt_winter_lights_2026";
  const zones: ZoneRecord[] = [
    {
      zone_id: "zone_main_gate",
      event_id: eventId,
      name: "Main Gate Plaza",
      description: "Primary attendee entry and security screening area",
      zone_type: "STANDARD",
      map_position: { x: 20, y: 80 },
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      zone_id: "zone_central_stage",
      event_id: eventId,
      name: "Central Lantern Stage",
      description: "Main cultural stage and high-density viewing lawn",
      zone_type: "STANDARD",
      map_position: { x: 50, y: 45 },
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      zone_id: "zone_medical_east",
      event_id: eventId,
      name: "East Medical Aid Tent",
      description: "First-aid station and ambulance standby bay",
      zone_type: "MEDICAL_AID",
      map_position: { x: 80, y: 50 },
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    {
      zone_id: "zone_exit_north",
      event_id: eventId,
      name: "North Emergency Exit",
      description: "Dedicated emergency egress corridor",
      zone_type: "EMERGENCY_EXIT",
      map_position: { x: 50, y: 12 },
      is_active: true,
      created_at: now,
      updated_at: now,
    },
  ];

  return {
    events: [
      {
        event_id: eventId,
        name: "Winter Lights Festival 2026",
        description:
          "Annual public lantern and cultural festival with multi-zone safety coordination.",
        venue: "Jawaharlal Nehru Grounds, New Delhi",
        start_at: "2026-12-19T16:00:00.000Z",
        end_at: "2026-12-20T23:00:00.000Z",
        timezone: "Asia/Kolkata",
        status: "ACTIVE",
        created_by: "admin-local",
        created_at: now,
        updated_at: now,
      },
    ],
    zones,
    reports: [],
    incidents: [],
    links: [],
    incident_links: [],
    separated_incidents: [],
    user_profiles: [],
    references: [],
    history: [],
    notes: [],
    responders: [
      {
        responder_id: "resp_ananya_med",
        event_id: eventId,
        name: "Ananya Sharma (Medical Unit)",
        contact: "Radio Ch-1 · +91-90000-10001",
        status: "AVAILABLE",
        active_assignment_id: null,
        active_incident_id: null,
        created_at: now,
        updated_at: now,
      },
      {
        responder_id: "resp_rohit_crowd",
        event_id: eventId,
        name: "Rohit Verma (Crowd Marshall)",
        contact: "Radio Ch-2 · +91-90000-10002",
        status: "AVAILABLE",
        active_assignment_id: null,
        active_incident_id: null,
        created_at: now,
        updated_at: now,
      },
      {
        responder_id: "resp_meera_sec",
        event_id: eventId,
        name: "Meera Nair (Gate Security)",
        contact: "Radio Ch-3 · +91-90000-10003",
        status: "OFF_DUTY",
        active_assignment_id: null,
        active_incident_id: null,
        created_at: now,
        updated_at: now,
      },
    ],
    assignments: [],
    local_users: [
      {
        user_id: "user_admin_local",
        email: "admin@festivesafe.local",
        display_name: "Local Event Admin",
        role: "EVENT_ADMIN",
        assigned_event_ids: [eventId],
      },
      {
        user_id: "user_coord_local",
        email: "coordinator@festivesafe.local",
        display_name: "Local Safety Coordinator",
        role: "COORDINATOR",
        assigned_event_ids: [eventId],
      },
      {
        user_id: "user_resp_ananya",
        email: "ananya.med@festivesafe.local",
        display_name: "Ananya Sharma (Responder)",
        role: "RESPONDER",
        assigned_event_ids: [eventId],
        responder_id: "resp_ananya_med",
      },
      {
        user_id: "user_resp_rohit",
        email: "rohit.crowd@festivesafe.local",
        display_name: "Rohit Verma (Responder)",
        role: "RESPONDER",
        assigned_event_ids: [eventId],
        responder_id: "resp_rohit_crowd",
      },
      {
        user_id: "user_coord_other",
        email: "other.coord@festivesafe.local",
        display_name: "Other Event Coordinator",
        role: "COORDINATOR",
        assigned_event_ids: ["evt_other_unassigned"],
      },
    ],
    ai_analyses: [],
  };
}

/**
 * Local development persistence adapter backed by a JSON file on disk.
 * Implements the exact FestiveSafeRepository contract used by DynamoDbRepository
 * so local development and testing work without deploying AWS resources.
 */
export class LocalFileRepository implements FestiveSafeRepository {
  public readonly mode = "local" as const;
  private readonly filePath: string;

  constructor(filePath?: string) {
    this.filePath =
      filePath ||
      process.env.LOCAL_DATA_FILE ||
      path.resolve(process.cwd(), ".local-data", "festivesafe-dev.json");
  }

  private readStore(): LocalStoreData {
    if (!fs.existsSync(this.filePath)) {
      const seeded = createInitialSeedData();
      this.writeStore(seeded);
      return seeded;
    }
    const raw = fs.readFileSync(this.filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
    const normalizedIncidents = (parsed.incidents ?? []).map((inc) => ({
      ...inc,
      status:
        (inc.status as string) === "REPORTED"
          ? ("RECEIVED" as IncidentStatus)
          : inc.status,
    }));
    const normalizedHistory = (parsed.history ?? []).map((h) => ({
      ...h,
      actor_role:
        h.actor_role ??
        (h.actor_mode === "public"
          ? "PUBLIC"
          : h.actor_id.startsWith("resp_")
            ? "RESPONDER"
            : "COORDINATOR"),
      previous_value: h.previous_value ?? h.previous_status,
      new_value: h.new_value ?? h.new_status,
    }));
    const allEventIds = (parsed.events ?? []).map((e) => e.event_id);
    const defaultUsers: LocalUserRecord[] = [
      {
        user_id: "user_admin_local",
        email: "admin@festivesafe.local",
        display_name: "Local Event Admin",
        role: "EVENT_ADMIN",
        assigned_event_ids: allEventIds,
      },
      {
        user_id: "user_coord_local",
        email: "coordinator@festivesafe.local",
        display_name: "Local Safety Coordinator",
        role: "COORDINATOR",
        assigned_event_ids: allEventIds,
      },
      {
        user_id: "user_resp_ananya",
        email: "ananya.med@festivesafe.local",
        display_name: "Ananya Sharma (Responder)",
        role: "RESPONDER",
        assigned_event_ids: allEventIds,
        responder_id: "resp_ananya_med",
      },
      {
        user_id: "user_resp_rohit",
        email: "rohit.crowd@festivesafe.local",
        display_name: "Rohit Verma (Responder)",
        role: "RESPONDER",
        assigned_event_ids: allEventIds,
        responder_id: "resp_rohit_crowd",
      },
      {
        user_id: "user_coord_other",
        email: "other.coord@festivesafe.local",
        display_name: "Other Event Coordinator",
        role: "COORDINATOR",
        assigned_event_ids: ["evt_other_unassigned"],
      },
    ];
    return {
      events: parsed.events ?? [],
      zones: parsed.zones ?? [],
      reports: parsed.reports ?? [],
      incidents: normalizedIncidents,
      links: parsed.links ?? [],
      incident_links: parsed.incident_links ?? [],
      separated_incidents: parsed.separated_incidents ?? [],
      user_profiles: parsed.user_profiles ?? [],
      references: parsed.references ?? [],
      history: normalizedHistory,
      notes: parsed.notes ?? [],
      responders: parsed.responders ?? [],
      assignments: parsed.assignments ?? [],
      local_users: parsed.local_users ?? defaultUsers,
      ai_analyses: parsed.ai_analyses ?? [],
    };
  }

  private writeStore(data: LocalStoreData): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const serialized = JSON.stringify(data, null, 2);
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, "utf8");
    try {
      fs.renameSync(tmpPath, this.filePath);
    } catch (err: unknown) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String(err.code)
          : "";
      if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
        // Windows file indexers/AV can momentarily lock rename targets; fall back to direct overwrite.
        fs.writeFileSync(this.filePath, serialized, "utf8");
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
        return;
      }
      throw err;
    }
  }

  async listEvents(): Promise<EventRecord[]> {
    const store = this.readStore();
    return [...store.events].sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  }

  async getEvent(eventId: string): Promise<EventRecord | null> {
    const store = this.readStore();
    return store.events.find((e) => e.event_id === eventId) ?? null;
  }

  async createEvent(input: CreateEventInput): Promise<EventRecord> {
    const store = this.readStore();
    const now = new Date().toISOString();
    const event: EventRecord = {
      event_id: `evt_${randomUUID().slice(0, 12)}`,
      name: input.name,
      description: input.description,
      venue: input.venue,
      start_at: input.start_at,
      end_at: input.end_at,
      timezone: input.timezone,
      status: input.status,
      created_by: input.created_by,
      created_at: now,
      updated_at: now,
    };
    store.events.push(event);
    this.writeStore(store);
    return event;
  }

  async updateEvent(
    eventId: string,
    input: UpdateEventInput
  ): Promise<EventRecord | null> {
    const store = this.readStore();
    const idx = store.events.findIndex((e) => e.event_id === eventId);
    if (idx === -1) return null;
    const existing = store.events[idx]!;
    const updated: EventRecord = {
      ...existing,
      ...input,
      updated_at: new Date().toISOString(),
    };
    store.events[idx] = updated;
    this.writeStore(store);
    return updated;
  }

  async listZones(eventId: string): Promise<ZoneRecord[]> {
    const store = this.readStore();
    return store.zones
      .filter((z) => z.event_id === eventId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getZone(eventId: string, zoneId: string): Promise<ZoneRecord | null> {
    const store = this.readStore();
    return (
      store.zones.find(
        (z) => z.event_id === eventId && z.zone_id === zoneId
      ) ?? null
    );
  }

  async createZone(
    eventId: string,
    input: CreateZoneInput
  ): Promise<ZoneRecord> {
    const store = this.readStore();
    const now = new Date().toISOString();
    const zone: ZoneRecord = {
      zone_id: `zone_${randomUUID().slice(0, 12)}`,
      event_id: eventId,
      name: input.name,
      description: input.description,
      zone_type: input.zone_type,
      ...(input.map_position ? { map_position: input.map_position } : {}),
      is_active: input.is_active,
      created_at: now,
      updated_at: now,
    };
    store.zones.push(zone);
    this.writeStore(store);
    return zone;
  }

  async updateZone(
    eventId: string,
    zoneId: string,
    input: UpdateZoneInput
  ): Promise<ZoneRecord | null> {
    const store = this.readStore();
    const idx = store.zones.findIndex(
      (z) => z.event_id === eventId && z.zone_id === zoneId
    );
    if (idx === -1) return null;
    const existing = store.zones[idx]!;
    const updated: ZoneRecord = {
      ...existing,
      ...input,
      updated_at: new Date().toISOString(),
    };
    store.zones[idx] = updated;
    this.writeStore(store);
    return updated;
  }

  async createReportAndIncident(
    input: CreateReportAndIncidentInput
  ): Promise<CreateReportAndIncidentResult> {
    const store = this.readStore();

    if (input.client_submission_id) {
      const existingReport = store.reports.find(
        (r) =>
          r.event_id === input.event_id &&
          r.client_submission_id === input.client_submission_id
      );
      if (existingReport) {
        const existingIncident = store.incidents.find(
          (i) => i.primary_report_id === existingReport.report_id
        );
        if (existingIncident) {
          return {
            report: existingReport,
            incident: existingIncident,
            deduplicated: true,
          };
        }
      }
    }

    const now = new Date().toISOString();
    const reportId = `rep_${randomUUID().slice(0, 12)}`;
    const incidentId = `inc_${randomUUID().slice(0, 12)}`;

    const report: ReportRecord = {
      report_id: reportId,
      event_id: input.event_id,
      zone_id: input.zone_id,
      ...(input.preselected_zone_id
        ? { preselected_zone_id: input.preselected_zone_id }
        : {}),
      original_text: input.original_text,
      category: input.category,
      anonymous: input.anonymous,
      consent_acknowledged: input.consent_acknowledged,
      media_keys: [...input.media_keys],
      ...(input.client_submission_id
        ? { client_submission_id: input.client_submission_id }
        : {}),
      server_received_at: now,
      submission_status: "RECEIVED",
      reference_code: input.reference_code,
      reporter_reference_hash: input.reporter_reference_hash,
    };

    const summary =
      input.original_text.length > 140
        ? `${input.original_text.slice(0, 137)}...`
        : input.original_text;

    const incident: IncidentRecord = {
      incident_id: incidentId,
      event_id: input.event_id,
      category: input.category,
      summary,
      priority: input.category === "MEDICAL" ? "HIGH" : "MEDIUM",
      status: "RECEIVED",
      zone_id: input.zone_id,
      reference_code: input.reference_code,
      primary_report_id: reportId,
      reporter_reference_hash: input.reporter_reference_hash,
      created_at: now,
      updated_at: now,
      version: 1,
    };

    const link: ReportIncidentLink = {
      incident_id: incidentId,
      report_id: reportId,
      relationship_type: "PRIMARY",
      created_at: now,
    };

    const reference: ReferenceLookupRecord = {
      reference_hash: input.reporter_reference_hash,
      report_id: reportId,
      event_id: input.event_id,
      incident_id: incidentId,
      public_status: PUBLIC_STATUS_LABELS.RECEIVED,
      updated_at: now,
    };

    const initialHistory: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: incidentId,
      event_id: input.event_id,
      previous_status: "RECEIVED",
      new_status: "RECEIVED",
      previous_value: "NONE",
      new_value: "RECEIVED",
      action: "REPORT_RECEIVED",
      actor_id: input.anonymous ? "PUBLIC_ANONYMOUS" : "PUBLIC_REPORTER",
      actor_role: "PUBLIC",
      actor_mode: "public",
      timestamp: now,
    };

    store.reports.push(report);
    store.incidents.push(incident);
    store.links.push(link);
    store.references.push(reference);
    store.history.push(initialHistory);
    this.writeStore(store);

    return { report, incident };
  }

  async listIncidents(
    eventId: string,
    filters?: ListIncidentsFilters
  ): Promise<IncidentRecord[]> {
    const store = this.readStore();
    let results = store.incidents.filter((i) => i.event_id === eventId);

    if (filters?.status) {
      results = results.filter((i) => i.status === filters.status);
    }
    if (filters?.category) {
      results = results.filter((i) => i.category === filters.category);
    }
    if (filters?.priority) {
      results = results.filter((i) => i.priority === filters.priority);
    }
    if (filters?.zone_id) {
      results = results.filter((i) => i.zone_id === filters.zone_id);
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      results = results.filter((i) => {
        if (
          i.summary.toLowerCase().includes(q) ||
          i.reference_code.toLowerCase().includes(q) ||
          i.incident_id.toLowerCase().includes(q)
        ) {
          return true;
        }
        const primary = store.reports.find(
          (r) => r.report_id === i.primary_report_id
        );
        return primary ? primary.original_text.toLowerCase().includes(q) : false;
      });
    }

    return results.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  private buildIncidentDetail(
    store: LocalStoreData,
    incident: IncidentRecord
  ): IncidentDetail {
    const zone =
      store.zones.find(
        (z) => z.event_id === incident.event_id && z.zone_id === incident.zone_id
      ) ?? null;

    const links = store.links.filter(
      (l) => l.incident_id === incident.incident_id
    );
    const reports = links
      .map((link) => {
        const rep = store.reports.find((r) => r.report_id === link.report_id);
        if (!rep) return null;
        const { reporter_reference_hash: _omit, ...safeReport } = rep;
        return {
          ...safeReport,
          relationship_type: link.relationship_type,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const notes = store.notes
      .filter((n) => n.incident_id === incident.incident_id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const history = store.history
      .filter((h) => h.incident_id === incident.incident_id)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    const assignments = store.assignments
      .filter((a) => a.incident_id === incident.incident_id)
      .sort((a, b) => b.assigned_at.localeCompare(a.assigned_at))
      .map((a) => ({
        ...a,
        is_overdue: isAssignmentOverdue(a),
      }));

    const aiAnalysis =
      store.ai_analyses
        .filter((a) => a.incident_id === incident.incident_id)
        .sort((a, b) => b.processed_at.localeCompare(a.processed_at))[0] ??
      null;

    const eventZones = store.zones.filter((z) => z.event_id === incident.event_id);
    const zonesById = new Map(eventZones.map((z) => [z.zone_id, z]));
    const incidentLinks = store.incident_links.filter(
      (l) => l.incident_id === incident.incident_id
    );
    const linkedIncidents: LinkedIncidentSummary[] = incidentLinks
      .map((l) => {
        const target = store.incidents.find(
          (i) => i.incident_id === l.target_incident_id
        );
        if (!target) return null;
        return {
          incident_id: target.incident_id,
          reference_code: target.reference_code,
          category: target.category,
          priority: target.priority,
          status: target.status,
          zone_id: target.zone_id,
          zone_name: zonesById.get(target.zone_id)?.name ?? target.zone_id,
          summary: target.summary,
          relationship_type: l.relationship_type,
          created_at: l.created_at,
          created_by: l.created_by,
          ...(l.note ? { note: l.note } : {}),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const separatedIds = new Set(
      store.separated_incidents
        .filter((s) => s.incident_id === incident.incident_id)
        .map((s) => s.target_incident_id)
    );
    const excludedIds = new Set<string>([
      ...linkedIncidents.map((l) => l.incident_id),
      ...separatedIds,
    ]);
    const reportsById = new Map(
      store.reports
        .filter((r) => r.event_id === incident.event_id)
        .map((r) => [r.report_id, r])
    );
    const primaryReport = reportsById.get(incident.primary_report_id);
    const relatedCandidates = findRelatedIncidentCandidates({
      targetIncident: incident,
      targetText: primaryReport?.original_text ?? incident.summary,
      eventIncidents: store.incidents.filter(
        (i) => i.event_id === incident.event_id
      ),
      reportsById,
      zonesById,
      excludedIncidentIds: excludedIds,
    });

    const { reporter_reference_hash: _omitIncHash, ...safeIncident } = incident;
    return {
      incident: safeIncident,
      zone,
      reports,
      notes,
      history,
      assignments,
      ai_analysis: aiAnalysis,
      linked_incidents: linkedIncidents,
      related_candidates: relatedCandidates,
    };
  }

  async getIncidentDetail(
    eventId: string,
    incidentId: string
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const incident = store.incidents.find(
      (i) => i.event_id === eventId && i.incident_id === incidentId
    );
    if (!incident) return null;
    return this.buildIncidentDetail(store, incident);
  }

  async findIncidentDetailById(
    incidentId: string
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const incident = store.incidents.find((i) => i.incident_id === incidentId);
    if (!incident) return null;
    return this.buildIncidentDetail(store, incident);
  }

  async transitionIncidentStatus(
    input: TransitionIncidentStatusInput
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const idx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (idx === -1) return null;

    const existing = store.incidents[idx]!;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }
    if (!canTransitionStatus(existing.status, input.new_status)) {
      throw new InvalidTransitionError(existing.status, input.new_status);
    }

    const now = new Date().toISOString();
    const updated: IncidentRecord = {
      ...existing,
      status: input.new_status,
      updated_at: now,
      version: existing.version + 1,
      ...(input.new_status === "VERIFIED"
        ? { verified_by: input.actor_id, verified_at: now }
        : {}),
      ...(input.new_status === "REJECTED" && input.reason
        ? { rejection_reason: input.reason }
        : {}),
    };

    const action =
      input.new_status === "VERIFIED"
        ? "INCIDENT_VERIFIED"
        : input.new_status === "REJECTED"
          ? "INCIDENT_REJECTED"
          : "STATUS_CHANGED";

    const historyEntry: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      previous_status: existing.status,
      new_status: input.new_status,
      previous_value: existing.status,
      new_value: input.new_status,
      action,
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.note ? { note: input.note } : {}),
    };

    store.incidents[idx] = updated;
    store.history.push(historyEntry);

    if (input.note) {
      store.notes.push({
        note_id: `note_${randomUUID().slice(0, 12)}`,
        incident_id: existing.incident_id,
        event_id: existing.event_id,
        author_id: input.actor_id,
        actor_mode: input.actor_mode,
        text: input.note,
        created_at: now,
      });
    }

    const refIdx = store.references.findIndex(
      (r) => r.incident_id === existing.incident_id
    );
    if (refIdx !== -1) {
      store.references[refIdx] = {
        ...store.references[refIdx]!,
        public_status: PUBLIC_STATUS_LABELS[input.new_status],
        updated_at: now,
      };
    }

    this.writeStore(store);
    return this.buildIncidentDetail(store, updated);
  }

  async updateIncidentPriority(
    input: UpdateIncidentPriorityInput
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const idx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (idx === -1) return null;

    const existing = store.incidents[idx]!;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    const now = new Date().toISOString();
    const updated: IncidentRecord = {
      ...existing,
      priority: input.priority,
      updated_at: now,
      version: existing.version + 1,
    };

    const historyEntry: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      previous_status: existing.status,
      new_status: existing.status,
      previous_value: existing.priority,
      new_value: input.priority,
      action: "PRIORITY_UPDATED",
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      note:
        input.note ??
        `Priority changed from ${existing.priority} to ${input.priority}`,
    };

    store.incidents[idx] = updated;
    store.history.push(historyEntry);
    this.writeStore(store);
    return this.buildIncidentDetail(store, updated);
  }

  async addCoordinatorNote(
    input: AddCoordinatorNoteInput
  ): Promise<{
    note: CoordinatorNoteRecord;
    history: IncidentHistoryRecord;
    detail: IncidentDetail;
  } | null> {
    const store = this.readStore();
    const idx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (idx === -1) return null;

    const existing = store.incidents[idx]!;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    const now = new Date().toISOString();
    const updated: IncidentRecord = {
      ...existing,
      updated_at: now,
      version: existing.version + 1,
    };

    const noteRecord: CoordinatorNoteRecord = {
      note_id: `note_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      author_id: input.actor_id,
      actor_mode: input.actor_mode,
      text: input.note,
      created_at: now,
    };

    const historyEntry: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      previous_status: existing.status,
      new_status: existing.status,
      previous_value: existing.status,
      new_value: existing.status,
      action: "NOTE_ADDED",
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      note: input.note,
    };

    store.incidents[idx] = updated;
    store.notes.push(noteRecord);
    store.history.push(historyEntry);
    this.writeStore(store);

    return {
      note: noteRecord,
      history: historyEntry,
      detail: this.buildIncidentDetail(store, updated),
    };
  }

  async listResponders(eventId: string): Promise<ResponderRecord[]> {
    const store = this.readStore();
    return store.responders
      .filter((r) => r.event_id === eventId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getResponder(responderId: string): Promise<ResponderRecord | null> {
    const store = this.readStore();
    return (
      store.responders.find((r) => r.responder_id === responderId) ?? null
    );
  }

  async createResponder(
    eventId: string,
    input: CreateResponderInput
  ): Promise<ResponderRecord> {
    const store = this.readStore();
    const now = new Date().toISOString();
    const responder: ResponderRecord = {
      responder_id: `resp_${randomUUID().slice(0, 12)}`,
      event_id: eventId,
      name: input.name,
      contact: input.contact,
      status: input.status,
      active_assignment_id: null,
      active_incident_id: null,
      created_at: now,
      updated_at: now,
    };
    store.responders.push(responder);
    this.writeStore(store);
    return responder;
  }

  async updateResponderStatus(
    responderId: string,
    status: ResponderStatus
  ): Promise<ResponderRecord | null> {
    const store = this.readStore();
    const idx = store.responders.findIndex(
      (r) => r.responder_id === responderId
    );
    if (idx === -1) return null;

    const existing = store.responders[idx]!;
    if (existing.active_assignment_id && status !== "BUSY") {
      throw new DomainRuleError(
        "RESPONDER_HAS_ACTIVE_ASSIGNMENT",
        "Cannot change status while responder has an active assignment"
      );
    }

    const updated: ResponderRecord = {
      ...existing,
      status,
      updated_at: new Date().toISOString(),
    };
    store.responders[idx] = updated;
    this.writeStore(store);
    return updated;
  }

  async assignIncident(
    input: AssignIncidentInput
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (incIdx === -1) return null;

    const incident = store.incidents[incIdx]!;
    if (incident.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    if (
      incident.status !== "VERIFIED" &&
      incident.status !== "ASSIGNED" &&
      incident.status !== "IN_PROGRESS"
    ) {
      throw new DomainRuleError(
        "INCIDENT_NOT_ASSIGNABLE",
        `Incident in status ${incident.status} must be VERIFIED before assignment`
      );
    }

    const respIdx = store.responders.findIndex(
      (r) =>
        r.responder_id === input.responder_id &&
        r.event_id === incident.event_id
    );
    if (respIdx === -1) {
      throw new DomainRuleError(
        "RESPONDER_NOT_FOUND",
        "Responder not found for this event"
      );
    }

    const responder = store.responders[respIdx]!;
    if (responder.status !== "AVAILABLE") {
      throw new DomainRuleError(
        "RESPONDER_UNAVAILABLE",
        `Responder ${responder.name} is currently ${responder.status}`
      );
    }

    const activeAssignmentIdx = store.assignments.findIndex(
      (a) => a.incident_id === incident.incident_id && a.status !== "CLOSED"
    );

    if (
      activeAssignmentIdx !== -1 &&
      store.assignments[activeAssignmentIdx]!.responder_id === responder.responder_id
    ) {
      throw new DomainRuleError(
        "DUPLICATE_ACTIVE_ASSIGNMENT",
        "This incident is already actively assigned to the selected responder"
      );
    }

    const now = new Date().toISOString();
    const deadlineIso =
      input.acknowledgement_deadline_iso ??
      new Date(
        Date.now() + input.acknowledgement_deadline_minutes * 60 * 1000
      ).toISOString();

    let isReassignment = false;
    let previousResponderName: string | undefined;
    if (activeAssignmentIdx !== -1) {
      isReassignment = true;
      const oldAssignment = store.assignments[activeAssignmentIdx]!;
      previousResponderName = oldAssignment.responder_name;
      store.assignments[activeAssignmentIdx] = {
        ...oldAssignment,
        status: "CLOSED",
        closed_at: now,
        review_note: `Reassigned to ${responder.name}`,
      };
      const oldRespIdx = store.responders.findIndex(
        (r) => r.responder_id === oldAssignment.responder_id
      );
      if (oldRespIdx !== -1) {
        store.responders[oldRespIdx] = {
          ...store.responders[oldRespIdx]!,
          status: "AVAILABLE",
          active_assignment_id: null,
          active_incident_id: null,
          updated_at: now,
        };
      }
    }

    const assignmentId = `asgn_${randomUUID().slice(0, 12)}`;
    const newAssignment: AssignmentRecord = {
      assignment_id: assignmentId,
      incident_id: incident.incident_id,
      event_id: incident.event_id,
      responder_id: responder.responder_id,
      responder_name: responder.name,
      status: "ASSIGNED",
      assigned_by: input.actor_id,
      assigned_at: now,
      acknowledgement_deadline: deadlineIso,
    };

    store.assignments.push(newAssignment);
    store.responders[respIdx] = {
      ...responder,
      status: "BUSY",
      active_assignment_id: assignmentId,
      active_incident_id: incident.incident_id,
      updated_at: now,
    };

    const prevStatus = incident.status;
    const updatedIncident: IncidentRecord = {
      ...incident,
      status: "ASSIGNED",
      updated_at: now,
      version: incident.version + 1,
    };
    store.incidents[incIdx] = updatedIncident;

    store.history.push({
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: incident.incident_id,
      event_id: incident.event_id,
      assignment_id: assignmentId,
      previous_status: prevStatus,
      new_status: "ASSIGNED",
      previous_value: previousResponderName ?? prevStatus,
      new_value: responder.name,
      action: isReassignment ? "RESPONDER_REASSIGNED" : "RESPONDER_ASSIGNED",
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      note:
        input.note ??
        `${isReassignment ? "Reassigned" : "Assigned"} to ${responder.name} (ack deadline: ${deadlineIso})`,
    });

    const refIdx = store.references.findIndex(
      (r) => r.incident_id === incident.incident_id
    );
    if (refIdx !== -1) {
      store.references[refIdx] = {
        ...store.references[refIdx]!,
        public_status: PUBLIC_STATUS_LABELS.ASSIGNED,
        updated_at: now,
      };
    }

    this.writeStore(store);
    return this.buildIncidentDetail(store, updatedIncident);
  }

  private buildResponderAssignmentView(
    store: LocalStoreData,
    assignment: AssignmentRecord
  ): ResponderAssignmentView | null {
    const incident = store.incidents.find(
      (i) => i.incident_id === assignment.incident_id
    );
    if (!incident) return null;
    const evt = store.events.find((e) => e.event_id === incident.event_id);
    const zone =
      store.zones.find(
        (z) => z.event_id === incident.event_id && z.zone_id === incident.zone_id
      ) ?? null;
    const primaryReport = store.reports.find(
      (r) => r.report_id === incident.primary_report_id
    );
    const { reporter_reference_hash: _omit, ...safeIncident } = incident;
    return {
      assignment,
      is_overdue: isAssignmentOverdue(assignment),
      event_name: evt?.name ?? "Event",
      incident: safeIncident,
      zone,
      original_description: primaryReport?.original_text ?? incident.summary,
    };
  }

  async listResponderAssignments(
    responderId: string
  ): Promise<ResponderAssignmentView[]> {
    const store = this.readStore();
    return store.assignments
      .filter((a) => a.responder_id === responderId)
      .sort((a, b) => b.assigned_at.localeCompare(a.assigned_at))
      .map((a) => this.buildResponderAssignmentView(store, a))
      .filter((v): v is ResponderAssignmentView => v !== null);
  }

  async acknowledgeAssignment(
    assignmentId: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null> {
    const store = this.readStore();
    const idx = store.assignments.findIndex(
      (a) => a.assignment_id === assignmentId
    );
    if (idx === -1) return null;

    const existing = store.assignments[idx]!;
    if (existing.status !== "ASSIGNED") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Cannot acknowledge assignment in status ${existing.status}`
      );
    }

    const now = new Date().toISOString();
    const updated: AssignmentRecord = {
      ...existing,
      status: "ACKNOWLEDGED",
      acknowledged_at: now,
    };
    store.assignments[idx] = updated;

    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === existing.incident_id
    );
    if (incIdx !== -1) {
      const inc = store.incidents[incIdx]!;
      store.incidents[incIdx] = {
        ...inc,
        updated_at: now,
        version: inc.version + 1,
      };
      store.history.push({
        history_id: `hist_${randomUUID().slice(0, 12)}`,
        incident_id: inc.incident_id,
        event_id: inc.event_id,
        assignment_id: existing.assignment_id,
        previous_status: inc.status,
        new_status: inc.status,
        previous_value: "ASSIGNED",
        new_value: "ACKNOWLEDGED",
        action: "ASSIGNMENT_ACKNOWLEDGED",
        actor_id: existing.responder_id,
        actor_role: "RESPONDER",
        actor_mode: actorMode,
        timestamp: now,
        note: `Acknowledged by ${existing.responder_name}`,
      });
    }

    this.writeStore(store);
    return this.buildResponderAssignmentView(store, updated);
  }

  async startAssignmentWork(
    assignmentId: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null> {
    const store = this.readStore();
    const idx = store.assignments.findIndex(
      (a) => a.assignment_id === assignmentId
    );
    if (idx === -1) return null;

    const existing = store.assignments[idx]!;
    if (existing.status !== "ACKNOWLEDGED") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Assignment must be ACKNOWLEDGED before starting work (current: ${existing.status})`
      );
    }

    const now = new Date().toISOString();
    const updated: AssignmentRecord = {
      ...existing,
      status: "IN_PROGRESS",
      started_at: now,
    };
    store.assignments[idx] = updated;

    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === existing.incident_id
    );
    if (incIdx !== -1) {
      const inc = store.incidents[incIdx]!;
      const prevStatus = inc.status;
      store.incidents[incIdx] = {
        ...inc,
        status: "IN_PROGRESS",
        updated_at: now,
        version: inc.version + 1,
      };
      store.history.push({
        history_id: `hist_${randomUUID().slice(0, 12)}`,
        incident_id: inc.incident_id,
        event_id: inc.event_id,
        assignment_id: existing.assignment_id,
        previous_status: prevStatus,
        new_status: "IN_PROGRESS",
        previous_value: prevStatus,
        new_value: "IN_PROGRESS",
        action: "WORK_STARTED",
        actor_id: existing.responder_id,
        actor_role: "RESPONDER",
        actor_mode: actorMode,
        timestamp: now,
        note: `Work started by ${existing.responder_name}`,
      });
      const refIdx = store.references.findIndex(
        (r) => r.incident_id === inc.incident_id
      );
      if (refIdx !== -1) {
        store.references[refIdx] = {
          ...store.references[refIdx]!,
          public_status: PUBLIC_STATUS_LABELS.IN_PROGRESS,
          updated_at: now,
        };
      }
    }

    this.writeStore(store);
    return this.buildResponderAssignmentView(store, updated);
  }

  async submitAssignmentCompletion(
    assignmentId: string,
    resolutionNotes: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null> {
    const store = this.readStore();
    const idx = store.assignments.findIndex(
      (a) => a.assignment_id === assignmentId
    );
    if (idx === -1) return null;

    const existing = store.assignments[idx]!;
    if (existing.status !== "IN_PROGRESS") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Assignment must be IN_PROGRESS before submitting completion (current: ${existing.status})`
      );
    }

    const now = new Date().toISOString();
    const updated: AssignmentRecord = {
      ...existing,
      status: "COMPLETION_SUBMITTED",
      completion_submitted_at: now,
      resolution_notes: resolutionNotes,
    };
    store.assignments[idx] = updated;

    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === existing.incident_id
    );
    if (incIdx !== -1) {
      const inc = store.incidents[incIdx]!;
      store.incidents[incIdx] = {
        ...inc,
        updated_at: now,
        version: inc.version + 1,
      };
      store.history.push({
        history_id: `hist_${randomUUID().slice(0, 12)}`,
        incident_id: inc.incident_id,
        event_id: inc.event_id,
        assignment_id: existing.assignment_id,
        previous_status: inc.status,
        new_status: inc.status,
        previous_value: "IN_PROGRESS",
        new_value: "COMPLETION_SUBMITTED",
        action: "COMPLETION_SUBMITTED",
        actor_id: existing.responder_id,
        actor_role: "RESPONDER",
        actor_mode: actorMode,
        timestamp: now,
        note: `Completion submitted by ${existing.responder_name}: ${resolutionNotes}`,
      });
    }

    this.writeStore(store);
    return this.buildResponderAssignmentView(store, updated);
  }

  async reviewAssignmentCompletion(
    input: ReviewCompletionInput
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (incIdx === -1) return null;

    const incident = store.incidents[incIdx]!;
    if (incident.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    const asgnIdx = store.assignments.findIndex(
      (a) =>
        a.assignment_id === input.assignment_id &&
        a.incident_id === input.incident_id
    );
    if (asgnIdx === -1) {
      throw new DomainRuleError(
        "ASSIGNMENT_NOT_FOUND",
        "Assignment not found for this incident"
      );
    }

    const assignment = store.assignments[asgnIdx]!;
    if (assignment.status !== "COMPLETION_SUBMITTED") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Assignment is not awaiting completion review (current: ${assignment.status})`
      );
    }

    const now = new Date().toISOString();
    let updatedIncident: IncidentRecord;

    if (input.decision === "APPROVE") {
      store.assignments[asgnIdx] = {
        ...assignment,
        status: "CLOSED",
        closed_at: now,
        reviewed_by: input.actor_id,
        review_decision: "APPROVE",
        ...(input.note ? { review_note: input.note } : {}),
      };

      const respIdx = store.responders.findIndex(
        (r) => r.responder_id === assignment.responder_id
      );
      if (respIdx !== -1) {
        store.responders[respIdx] = {
          ...store.responders[respIdx]!,
          status: "AVAILABLE",
          active_assignment_id: null,
          active_incident_id: null,
          updated_at: now,
        };
      }

      updatedIncident = {
        ...incident,
        status: "RESOLVED",
        updated_at: now,
        version: incident.version + 1,
      };
      store.incidents[incIdx] = updatedIncident;

      store.history.push({
        history_id: `hist_${randomUUID().slice(0, 12)}`,
        incident_id: incident.incident_id,
        event_id: incident.event_id,
        assignment_id: assignment.assignment_id,
        previous_status: incident.status,
        new_status: "RESOLVED",
        previous_value: incident.status,
        new_value: "RESOLVED",
        action: "COMPLETION_APPROVED",
        actor_id: input.actor_id,
        actor_role: "COORDINATOR",
        actor_mode: input.actor_mode,
        timestamp: now,
        ...(input.note ? { note: input.note } : {}),
      });

      const refIdx = store.references.findIndex(
        (r) => r.incident_id === incident.incident_id
      );
      if (refIdx !== -1) {
        store.references[refIdx] = {
          ...store.references[refIdx]!,
          public_status: PUBLIC_STATUS_LABELS.RESOLVED,
          updated_at: now,
        };
      }
    } else {
      store.assignments[asgnIdx] = {
        ...assignment,
        status: "IN_PROGRESS",
        completion_submitted_at: undefined,
        reviewed_by: input.actor_id,
        review_decision: "REJECT",
        review_note: input.note,
      };

      updatedIncident = {
        ...incident,
        updated_at: now,
        version: incident.version + 1,
      };
      store.incidents[incIdx] = updatedIncident;

      store.history.push({
        history_id: `hist_${randomUUID().slice(0, 12)}`,
        incident_id: incident.incident_id,
        event_id: incident.event_id,
        assignment_id: assignment.assignment_id,
        previous_status: incident.status,
        new_status: incident.status,
        previous_value: "COMPLETION_SUBMITTED",
        new_value: "IN_PROGRESS",
        action: "COMPLETION_REJECTED",
        actor_id: input.actor_id,
        actor_role: "COORDINATOR",
        actor_mode: input.actor_mode,
        timestamp: now,
        ...(input.note ? { reason: input.note } : {}),
      });
    }

    this.writeStore(store);
    return this.buildIncidentDetail(store, updatedIncident);
  }

  async listEventAuditHistory(
    eventId: string,
    filters?: ListAuditFilters
  ): Promise<IncidentHistoryRecord[]> {
    const store = this.readStore();
    let results = store.history.filter((h) => h.event_id === eventId);

    if (filters?.action) {
      results = results.filter((h) => h.action === filters.action);
    }
    if (filters?.actor_id) {
      const q = filters.actor_id.toLowerCase();
      results = results.filter((h) => h.actor_id.toLowerCase().includes(q));
    }
    if (filters?.actor_role) {
      results = results.filter((h) => h.actor_role === filters.actor_role);
    }
    if (filters?.incident_id) {
      results = results.filter((h) => h.incident_id === filters.incident_id);
    }
    if (filters?.from) {
      results = results.filter((h) => h.timestamp >= filters.from!);
    }
    if (filters?.to) {
      const toBound =
        filters.to.length === 10 ? `${filters.to}T23:59:59.999Z` : filters.to;
      results = results.filter((h) => h.timestamp <= toBound);
    }

    return results.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }

  async listLocalUsers(): Promise<LocalUserRecord[]> {
    const store = this.readStore();
    return store.local_users;
  }

  async getLocalUserById(userId: string): Promise<LocalUserRecord | null> {
    const store = this.readStore();
    return store.local_users.find((u) => u.user_id === userId) ?? null;
  }

  async grantEventAccessToUser(
    userId: string,
    eventId: string
  ): Promise<void> {
    const store = this.readStore();
    const idx = store.local_users.findIndex((u) => u.user_id === userId);
    if (idx !== -1) {
      const user = store.local_users[idx]!;
      if (!user.assigned_event_ids.includes(eventId)) {
        store.local_users[idx] = {
          ...user,
          assigned_event_ids: [...user.assigned_event_ids, eventId],
        };
        this.writeStore(store);
      }
    }
  }

  async listEventAiAnalyses(eventId: string): Promise<AiAnalysisRecord[]> {
    const store = this.readStore();
    return store.ai_analyses.filter((a) => a.event_id === eventId);
  }

  async saveAiAnalysis(
    record: AiAnalysisRecord,
    retryActor?: { actor_id: string; actor_mode: "local_dev" | "cognito" }
  ): Promise<void> {
    const store = this.readStore();
    store.ai_analyses.push(record);
    if (retryActor) {
      const inc = store.incidents.find(
        (i) => i.incident_id === record.incident_id
      );
      if (inc) {
        store.history.push({
          history_id: `hist_${randomUUID().slice(0, 12)}`,
          incident_id: inc.incident_id,
          event_id: inc.event_id,
          previous_status: inc.status,
          new_status: inc.status,
          previous_value: inc.status,
          new_value: record.status,
          action: "AI_ANALYSIS_RETRIED",
          actor_id: retryActor.actor_id,
          actor_role: "COORDINATOR",
          actor_mode: retryActor.actor_mode,
          timestamp: record.processed_at,
          note: `AI analysis (${record.provider}/${record.model_id}): ${record.status}`,
        });
      }
    }
    this.writeStore(store);
  }

  async reviewAiAnalysis(
    input: ReviewAiAnalysisInput
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (incIdx === -1) return null;

    const existing = store.incidents[incIdx]!;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    const aiIdx = store.ai_analyses
      .map((a, idx) => ({ a, idx }))
      .filter((x) => x.a.incident_id === existing.incident_id)
      .sort((x, y) => y.a.processed_at.localeCompare(x.a.processed_at))[0]?.idx;

    if (aiIdx === undefined) {
      throw new DomainRuleError(
        "AI_ANALYSIS_NOT_FOUND",
        "No AI analysis record found for this incident"
      );
    }

    const aiRecord = store.ai_analyses[aiIdx]!;
    if (aiRecord.status !== "COMPLETED" || !aiRecord.structured) {
      throw new DomainRuleError(
        "AI_ANALYSIS_NOT_COMPLETED",
        "Cannot review an incomplete or failed AI analysis"
      );
    }

    const now = new Date().toISOString();
    let newCategory = existing.category;
    let newPriority = existing.priority;

    if (input.decision === "ACCEPT") {
      newCategory = aiRecord.structured.suggested_category;
      newPriority = aiRecord.structured.suggested_urgency;
    } else if (input.decision === "MODIFY") {
      newCategory = input.category ?? aiRecord.structured.suggested_category;
      newPriority = input.priority ?? aiRecord.structured.suggested_urgency;
    }

    const updatedIncident: IncidentRecord = {
      ...existing,
      category: newCategory,
      priority: newPriority,
      updated_at: now,
      version: existing.version + 1,
    };
    store.incidents[incIdx] = updatedIncident;

    const reviewStatus =
      input.decision === "ACCEPT"
        ? "ACCEPTED"
        : input.decision === "MODIFY"
          ? "MODIFIED"
          : "REJECTED";

    store.ai_analyses[aiIdx] = {
      ...aiRecord,
      review_status: reviewStatus,
      reviewed_by: input.actor_id,
      reviewed_at: now,
      ...(input.note ? { review_note: input.note } : {}),
    };

    const action =
      input.decision === "ACCEPT"
        ? "AI_SUGGESTION_ACCEPTED"
        : input.decision === "MODIFY"
          ? "AI_SUGGESTION_MODIFIED"
          : "AI_SUGGESTION_REJECTED";

    store.history.push({
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      previous_status: existing.status,
      new_status: existing.status,
      previous_value: `${existing.category}/${existing.priority}`,
      new_value: `${newCategory}/${newPriority}`,
      action,
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      ...(input.note ? { note: input.note } : {}),
    });

    this.writeStore(store);
    return this.buildIncidentDetail(store, updatedIncident);
  }

  async linkOrSeparateIncidents(
    input: LinkIncidentInput
  ): Promise<IncidentDetail | null> {
    const store = this.readStore();
    const incIdx = store.incidents.findIndex(
      (i) => i.incident_id === input.incident_id
    );
    if (incIdx === -1) return null;

    const incident = store.incidents[incIdx]!;
    if (incident.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    if (input.target_incident_id === input.incident_id) {
      throw new DomainRuleError(
        "SELF_LINK_NOT_ALLOWED",
        "An incident cannot be linked to itself"
      );
    }

    const target = store.incidents.find(
      (i) => i.incident_id === input.target_incident_id
    );
    if (!target) {
      throw new DomainRuleError(
        "TARGET_INCIDENT_NOT_FOUND",
        "Target incident not found"
      );
    }
    if (target.event_id !== incident.event_id) {
      throw new DomainRuleError(
        "CROSS_EVENT_LINK_FORBIDDEN",
        "Cannot link incidents from different events"
      );
    }

    const now = new Date().toISOString();

    if (input.relationship_type === "SEPARATE") {
      const alreadySeparated = store.separated_incidents.some(
        (s) =>
          s.incident_id === incident.incident_id &&
          s.target_incident_id === target.incident_id
      );
      const hadLink = store.incident_links.some(
        (l) =>
          l.incident_id === incident.incident_id &&
          l.target_incident_id === target.incident_id
      );
      if (alreadySeparated && !hadLink) {
        throw new DomainRuleError(
          "ALREADY_SEPARATED",
          "These incidents are already marked as separate"
        );
      }

      store.incident_links = store.incident_links.filter(
        (l) =>
          !(
            (l.incident_id === incident.incident_id &&
              l.target_incident_id === target.incident_id) ||
            (l.incident_id === target.incident_id &&
              l.target_incident_id === incident.incident_id)
          )
      );
      store.links = store.links.filter(
        (l) =>
          !(
            l.incident_id === incident.incident_id &&
            l.report_id === target.primary_report_id &&
            l.relationship_type !== "PRIMARY"
          ) &&
          !(
            l.incident_id === target.incident_id &&
            l.report_id === incident.primary_report_id &&
            l.relationship_type !== "PRIMARY"
          )
      );
      if (!alreadySeparated) {
        store.separated_incidents.push(
          {
            incident_id: incident.incident_id,
            target_incident_id: target.incident_id,
            event_id: incident.event_id,
            created_by: input.actor_id,
            created_at: now,
            ...(input.note ? { note: input.note } : {}),
          },
          {
            incident_id: target.incident_id,
            target_incident_id: incident.incident_id,
            event_id: incident.event_id,
            created_by: input.actor_id,
            created_at: now,
            ...(input.note ? { note: input.note } : {}),
          }
        );
      }

      const updatedIncident: IncidentRecord = {
        ...incident,
        updated_at: now,
        version: incident.version + 1,
      };
      store.incidents[incIdx] = updatedIncident;
      store.history.push({
        history_id: `hist_${randomUUID().slice(0, 12)}`,
        incident_id: incident.incident_id,
        event_id: incident.event_id,
        previous_status: incident.status,
        new_status: incident.status,
        previous_value: target.reference_code,
        new_value: "SEPARATE",
        action: "INCIDENT_MARKED_SEPARATE",
        actor_id: input.actor_id,
        actor_role: "COORDINATOR",
        actor_mode: input.actor_mode,
        timestamp: now,
        note:
          input.note ??
          `Marked ${target.reference_code} (${target.incident_id}) as separate`,
      });
      this.writeStore(store);
      return this.buildIncidentDetail(store, updatedIncident);
    }

    const existingLinkIdx = store.incident_links.findIndex(
      (l) =>
        l.incident_id === incident.incident_id &&
        l.target_incident_id === target.incident_id
    );
    if (
      existingLinkIdx !== -1 &&
      store.incident_links[existingLinkIdx]!.relationship_type ===
        input.relationship_type
    ) {
      throw new DomainRuleError(
        "DUPLICATE_LINK",
        `Incident is already linked to ${target.reference_code} as ${input.relationship_type}`
      );
    }

    store.separated_incidents = store.separated_incidents.filter(
      (s) =>
        !(
          (s.incident_id === incident.incident_id &&
            s.target_incident_id === target.incident_id) ||
          (s.incident_id === target.incident_id &&
            s.target_incident_id === incident.incident_id)
        )
    );
    store.incident_links = store.incident_links.filter(
      (l) =>
        !(
          (l.incident_id === incident.incident_id &&
            l.target_incident_id === target.incident_id) ||
          (l.incident_id === target.incident_id &&
            l.target_incident_id === incident.incident_id)
        )
    );

    store.incident_links.push(
      {
        incident_id: incident.incident_id,
        target_incident_id: target.incident_id,
        event_id: incident.event_id,
        relationship_type: input.relationship_type,
        created_by: input.actor_id,
        created_at: now,
        ...(input.note ? { note: input.note } : {}),
      },
      {
        incident_id: target.incident_id,
        target_incident_id: incident.incident_id,
        event_id: incident.event_id,
        relationship_type: input.relationship_type,
        created_by: input.actor_id,
        created_at: now,
        ...(input.note ? { note: input.note } : {}),
      }
    );

    if (
      !store.links.some(
        (l) =>
          l.incident_id === incident.incident_id &&
          l.report_id === target.primary_report_id
      )
    ) {
      store.links.push({
        incident_id: incident.incident_id,
        report_id: target.primary_report_id,
        relationship_type: input.relationship_type,
        created_at: now,
      });
    }

    const updatedIncident: IncidentRecord = {
      ...incident,
      updated_at: now,
      version: incident.version + 1,
    };
    store.incidents[incIdx] = updatedIncident;

    const action =
      input.relationship_type === "DUPLICATE"
        ? "INCIDENT_CONFIRMED_DUPLICATE"
        : "INCIDENT_LINKED_RELATED";

    store.history.push({
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: incident.incident_id,
      event_id: incident.event_id,
      previous_status: incident.status,
      new_status: incident.status,
      previous_value: target.reference_code,
      new_value: input.relationship_type,
      action,
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      note:
        input.note ??
        `Linked ${target.reference_code} (${target.incident_id}) as ${input.relationship_type}`,
    });

    this.writeStore(store);
    return this.buildIncidentDetail(store, updatedIncident);
  }

  async findUserProfileByCognitoSub(
    cognitoSub: string
  ): Promise<UserProfileRecord | null> {
    const store = this.readStore();
    return (
      store.user_profiles.find((u) => u.cognito_subject === cognitoSub) ?? null
    );
  }

  async upsertUserProfile(
    profile: UserProfileRecord
  ): Promise<UserProfileRecord> {
    const store = this.readStore();
    const idx = store.user_profiles.findIndex(
      (u) => u.user_id === profile.user_id
    );
    if (idx === -1) {
      store.user_profiles.push(profile);
    } else {
      store.user_profiles[idx] = profile;
    }
    this.writeStore(store);
    return profile;
  }

  async getPublicStatus(
    referenceHash: string,
    referenceCode: string
  ): Promise<PublicStatusResult | null> {
    const store = this.readStore();
    const ref = store.references.find(
      (r) => r.reference_hash === referenceHash
    );
    if (!ref) return null;

    const event = store.events.find((e) => e.event_id === ref.event_id);
    return {
      reference_code: referenceCode,
      public_status: ref.public_status,
      updated_at: ref.updated_at,
      event_name: event?.name ?? "Event",
    };
  }
}
