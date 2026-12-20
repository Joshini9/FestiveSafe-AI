import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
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
  type LinkedIncidentSummary,
  type PublicStatusResult,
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

/**
 * Production Amazon DynamoDB single-table repository matching ARCHITECTURE.md.
 * Activated only when PERSISTENCE_MODE=dynamodb in deployed AWS Lambda environments.
 */
export class DynamoDbRepository implements FestiveSafeRepository {
  public readonly mode = "dynamodb" as const;
  private readonly docClient: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(
    tableName?: string,
    region?: string,
    docClient?: DynamoDBDocumentClient
  ) {
    this.tableName =
      tableName || process.env.DYNAMODB_TABLE_NAME || "festivesafe-dev-core";
    if (docClient) {
      this.docClient = docClient;
    } else {
      const client = new DynamoDBClient({
        region: region || process.env.AWS_REGION || "ap-south-1",
      });
      this.docClient = DynamoDBDocumentClient.from(client, {
        marshallOptions: { removeUndefinedValues: true },
      });
    }
  }

  async listEvents(): Promise<EventRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": "EVENTS" },
        ScanIndexForward: false,
      })
    );
    return (res.Items ?? []) as EventRecord[];
  }

  async getEvent(eventId: string): Promise<EventRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `EVENT#${eventId}`, SK: "META" },
      })
    );
    return (res.Item as EventRecord | undefined) ?? null;
  }

  async createEvent(input: CreateEventInput): Promise<EventRecord> {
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

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `EVENT#${event.event_id}`,
          SK: "META",
          GSI1PK: "EVENTS",
          GSI1SK: `${event.start_at}#${event.event_id}`,
          entity_type: "EVENT",
          ...event,
        },
        ConditionExpression: "attribute_not_exists(PK)",
      })
    );

    return event;
  }

  async updateEvent(
    eventId: string,
    input: UpdateEventInput
  ): Promise<EventRecord | null> {
    const existing = await this.getEvent(eventId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: EventRecord = { ...existing, ...input, updated_at: now };

    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `EVENT#${eventId}`, SK: "META" },
        UpdateExpression:
          "SET #name = :name, description = :desc, venue = :venue, start_at = :start, end_at = :end, timezone = :tz, #status = :status, updated_at = :now",
        ExpressionAttributeNames: { "#name": "name", "#status": "status" },
        ExpressionAttributeValues: {
          ":name": updated.name,
          ":desc": updated.description,
          ":venue": updated.venue,
          ":start": updated.start_at,
          ":end": updated.end_at,
          ":tz": updated.timezone,
          ":status": updated.status,
          ":now": now,
        },
        ConditionExpression: "attribute_exists(PK)",
      })
    );

    return updated;
  }

  async listZones(eventId: string): Promise<ZoneRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `EVENT#${eventId}`,
          ":sk": "ZONE#",
        },
      })
    );
    return (res.Items ?? []) as ZoneRecord[];
  }

  async getZone(eventId: string, zoneId: string): Promise<ZoneRecord | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `EVENT#${eventId}`, SK: `ZONE#${zoneId}` },
      })
    );
    return (res.Item as ZoneRecord | undefined) ?? null;
  }

  async createZone(
    eventId: string,
    input: CreateZoneInput
  ): Promise<ZoneRecord> {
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

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `EVENT#${eventId}`,
          SK: `ZONE#${zone.zone_id}`,
          entity_type: "ZONE",
          ...zone,
        },
        ConditionExpression: "attribute_not_exists(SK)",
      })
    );

    return zone;
  }

  async updateZone(
    eventId: string,
    zoneId: string,
    input: UpdateZoneInput
  ): Promise<ZoneRecord | null> {
    const existing = await this.getZone(eventId, zoneId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: ZoneRecord = { ...existing, ...input, updated_at: now };

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `EVENT#${eventId}`,
          SK: `ZONE#${zoneId}`,
          entity_type: "ZONE",
          ...updated,
        },
      })
    );

    return updated;
  }

  async createReportAndIncident(
    input: CreateReportAndIncidentInput
  ): Promise<CreateReportAndIncidentResult> {
    if (input.client_submission_id) {
      const idemRes = await this.docClient.send(
        new GetCommand({
          TableName: this.tableName,
          Key: {
            PK: `IDEMPOTENCY#${input.event_id}#${input.client_submission_id}`,
            SK: "META",
          },
        })
      );
      const existingMeta = idemRes.Item as
        | { report_id?: string; incident_id?: string }
        | undefined;
      if (existingMeta?.incident_id) {
        const detail = await this.getIncidentDetail(
          input.event_id,
          existingMeta.incident_id
        );
        const existingRaw = await this.getRawIncidentRecord(
          input.event_id,
          existingMeta.incident_id
        );
        if (detail && detail.reports[0] && existingRaw) {
          return {
            report: {
              ...detail.reports[0],
              reporter_reference_hash:
                existingRaw.reporter_reference_hash ?? input.reporter_reference_hash,
            },
            incident: existingRaw,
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

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${input.event_id}`,
            SK: `REPORT#${now}#${reportId}`,
            entity_type: "REPORT",
            ...report,
          },
          ConditionExpression: "attribute_not_exists(SK)",
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${input.event_id}`,
            SK: `INCIDENT#${incidentId}`,
            GSI1PK: `EVENT#${input.event_id}#STATUS#${incident.status}`,
            GSI1SK: `${now}#${incidentId}`,
            entity_type: "INCIDENT",
            ...incident,
          },
          ConditionExpression: "attribute_not_exists(SK)",
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${incidentId}`,
            SK: `LINK#REPORT#${reportId}`,
            entity_type: "REPORT_INCIDENT_LINK",
            incident_id: incidentId,
            report_id: reportId,
            event_id: input.event_id,
            relationship_type: "PRIMARY",
            created_at: now,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${incidentId}`,
            SK: `HIST#${now}#${initialHistory.history_id}`,
            entity_type: "INCIDENT_HISTORY",
            ...initialHistory,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${input.event_id}`,
            SK: `AUDIT#${now}#${initialHistory.history_id}`,
            entity_type: "EVENT_AUDIT",
            ...initialHistory,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `REF#${input.reporter_reference_hash}`,
            SK: "META",
            entity_type: "REFERENCE_LOOKUP",
            reference_hash: input.reporter_reference_hash,
            report_id: reportId,
            event_id: input.event_id,
            incident_id: incidentId,
            public_status: PUBLIC_STATUS_LABELS.RECEIVED,
            updated_at: now,
          },
        },
      },
    ];

    if (input.client_submission_id) {
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `IDEMPOTENCY#${input.event_id}#${input.client_submission_id}`,
            SK: "META",
            entity_type: "REPORT_IDEMPOTENCY",
            report_id: reportId,
            incident_id: incidentId,
            created_at: now,
          },
          ConditionExpression: "attribute_not_exists(PK)",
        },
      });
    }

    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: transactItems,
      })
    );

    return { report, incident };
  }

  async listIncidents(
    eventId: string,
    filters?: ListIncidentsFilters
  ): Promise<IncidentRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `EVENT#${eventId}`,
          ":sk": "INCIDENT#",
        },
      })
    );

    let items = (res.Items ?? []) as IncidentRecord[];
    if (filters?.status) items = items.filter((i) => i.status === filters.status);
    if (filters?.category) items = items.filter((i) => i.category === filters.category);
    if (filters?.priority) items = items.filter((i) => i.priority === filters.priority);
    if (filters?.zone_id) items = items.filter((i) => i.zone_id === filters.zone_id);
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      const repRes = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
          ExpressionAttributeValues: {
            ":pk": `EVENT#${eventId}`,
            ":sk": "REPORT#",
          },
        })
      );
      const reportsById = new Map(
        ((repRes.Items ?? []) as ReportRecord[]).map((r) => [r.report_id, r])
      );
      items = items.filter((i) => {
        if (
          i.summary.toLowerCase().includes(q) ||
          i.reference_code.toLowerCase().includes(q) ||
          i.incident_id.toLowerCase().includes(q)
        ) {
          return true;
        }
        const primary = reportsById.get(i.primary_report_id);
        return primary ? primary.original_text.toLowerCase().includes(q) : false;
      });
    }
    return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  private async getRawIncidentRecord(
    eventId: string,
    incidentId: string
  ): Promise<IncidentRecord | null> {
    const incRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `EVENT#${eventId}`, SK: `INCIDENT#${incidentId}` },
      })
    );
    return (incRes.Item as IncidentRecord | undefined) ?? null;
  }

  private async findRawIncidentRecord(
    incidentId: string
  ): Promise<IncidentRecord | null> {
    const linkRes = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `INCIDENT#${incidentId}`,
          ":sk": "LINK#REPORT#",
        },
        Limit: 1,
      })
    );
    const first = linkRes.Items?.[0] as { event_id?: string } | undefined;
    if (!first?.event_id) return null;
    return this.getRawIncidentRecord(first.event_id, incidentId);
  }

  async getIncidentDetail(
    eventId: string,
    incidentId: string
  ): Promise<IncidentDetail | null> {
    const incRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `EVENT#${eventId}`, SK: `INCIDENT#${incidentId}` },
      })
    );
    const incident = incRes.Item as IncidentRecord | undefined;
    if (!incident) return null;

    const [zone, repRes, incItemsRes, eventIncidents, eventZones] =
      await Promise.all([
        this.getZone(eventId, incident.zone_id),
        this.docClient.send(
          new QueryCommand({
            TableName: this.tableName,
            KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
            ExpressionAttributeValues: {
              ":pk": `EVENT#${eventId}`,
              ":sk": "REPORT#",
            },
          })
        ),
        this.docClient.send(
          new QueryCommand({
            TableName: this.tableName,
            KeyConditionExpression: "PK = :pk",
            ExpressionAttributeValues: { ":pk": `INCIDENT#${incidentId}` },
          })
        ),
        this.listIncidents(eventId),
        this.listZones(eventId),
      ]);

    const allReports = (repRes.Items ?? []) as ReportRecord[];
    const reportsById = new Map(allReports.map((r) => [r.report_id, r]));
    const incItems = incItemsRes.Items ?? [];

    const reportLinks = incItems
      .filter((i) => i.entity_type === "REPORT_INCIDENT_LINK")
      .map((i) => i as ReportIncidentLink);

    const linkedReports = reportLinks
      .map((link) => {
        const rep = reportsById.get(link.report_id);
        if (!rep) return null;
        const { reporter_reference_hash: _omit, ...rest } = rep;
        return {
          ...rest,
          relationship_type: link.relationship_type,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) =>
        a.relationship_type === "PRIMARY"
          ? -1
          : b.relationship_type === "PRIMARY"
            ? 1
            : 0
      );

    const primary = reportsById.get(incident.primary_report_id);
    const reports =
      linkedReports.length > 0
        ? linkedReports
        : primary
          ? [
              {
                ...(() => {
                  const { reporter_reference_hash: _omit, ...rest } = primary;
                  return rest;
                })(),
                relationship_type: "PRIMARY" as const,
              },
            ]
          : [];

    const history = incItems
      .filter((i) => i.entity_type === "INCIDENT_HISTORY")
      .map((i) => i as IncidentHistoryRecord)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    const notes = incItems
      .filter((i) => i.entity_type === "COORDINATOR_NOTE")
      .map((i) => i as CoordinatorNoteRecord)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const assignments = incItems
      .filter((i) => i.entity_type === "ASSIGNMENT")
      .map((i) => {
        const a = i as AssignmentRecord;
        return { ...a, is_overdue: isAssignmentOverdue(a) };
      })
      .sort((a, b) => b.assigned_at.localeCompare(a.assigned_at));

    const aiAnalysis =
      (incItems.find((i) => i.entity_type === "AI_ANALYSIS") as
        | AiAnalysisRecord
        | undefined) ?? null;

    const zonesById = new Map(eventZones.map((z) => [z.zone_id, z]));
    const incidentsById = new Map(eventIncidents.map((i) => [i.incident_id, i]));

    const incidentLinks = incItems
      .filter((i) => i.entity_type === "INCIDENT_LINK")
      .map((i) => i as IncidentLinkRecord);

    const linkedIncidents: LinkedIncidentSummary[] = incidentLinks
      .map((l) => {
        const target = incidentsById.get(l.target_incident_id);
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
      incItems
        .filter((i) => i.entity_type === "SEPARATED_INCIDENT")
        .map((i) => (i as SeparatedIncidentRecord).target_incident_id)
    );
    const excludedIds = new Set<string>([
      ...linkedIncidents.map((l) => l.incident_id),
      ...separatedIds,
    ]);
    const relatedCandidates = findRelatedIncidentCandidates({
      targetIncident: incident,
      targetText: primary?.original_text ?? incident.summary,
      eventIncidents,
      reportsById,
      zonesById,
      excludedIncidentIds: excludedIds,
    });

    const { reporter_reference_hash: _omitHash, ...safeIncident } = incident;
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

  async findIncidentDetailById(
    incidentId: string
  ): Promise<IncidentDetail | null> {
    const linkRes = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `INCIDENT#${incidentId}`,
          ":sk": "LINK#REPORT#",
        },
        Limit: 1,
      })
    );
    const first = linkRes.Items?.[0] as { event_id?: string } | undefined;
    if (!first?.event_id) return null;
    return this.getIncidentDetail(first.event_id, incidentId);
  }

  async transitionIncidentStatus(
    input: TransitionIncidentStatusInput
  ): Promise<IncidentDetail | null> {
    const existing = await this.findRawIncidentRecord(input.incident_id);
    if (!existing) return null;

    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }
    if (!canTransitionStatus(existing.status, input.new_status)) {
      throw new InvalidTransitionError(existing.status, input.new_status);
    }

    const now = new Date().toISOString();
    const historyEntry: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      previous_status: existing.status,
      new_status: input.new_status,
      previous_value: existing.status,
      new_value: input.new_status,
      action:
        input.new_status === "VERIFIED"
          ? "INCIDENT_VERIFIED"
          : input.new_status === "REJECTED"
            ? "INCIDENT_REJECTED"
            : "STATUS_CHANGED",
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.note ? { note: input.note } : {}),
    };

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${existing.event_id}`,
            SK: `INCIDENT#${existing.incident_id}`,
          },
          UpdateExpression:
            "SET #status = :status, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updated_at = :now, #version = :nextVer" +
            (input.new_status === "VERIFIED"
              ? ", verified_by = :actor, verified_at = :now"
              : "") +
            (input.new_status === "REJECTED" && input.reason
              ? ", rejection_reason = :reason"
              : ""),
          ConditionExpression: "#version = :expectedVer AND attribute_exists(PK)",
          ExpressionAttributeNames: {
            "#status": "status",
            "#version": "version",
          },
          ExpressionAttributeValues: {
            ":status": input.new_status,
            ":gsi1pk": `EVENT#${existing.event_id}#STATUS#${input.new_status}`,
            ":gsi1sk": `${now}#${existing.incident_id}`,
            ":now": now,
            ":nextVer": existing.version + 1,
            ":expectedVer": input.expected_version,
            ...(input.new_status === "VERIFIED"
              ? { ":actor": input.actor_id }
              : {}),
            ...(input.new_status === "REJECTED" && input.reason
              ? { ":reason": input.reason }
              : {}),
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${existing.incident_id}`,
            SK: `HIST#${now}#${historyEntry.history_id}`,
            entity_type: "INCIDENT_HISTORY",
            ...historyEntry,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${existing.event_id}`,
            SK: `AUDIT#${now}#${historyEntry.history_id}`,
            entity_type: "EVENT_AUDIT",
            ...historyEntry,
          },
        },
      },
    ];

    if (existing.reporter_reference_hash) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: { PK: `REF#${existing.reporter_reference_hash}`, SK: "META" },
          UpdateExpression: "SET public_status = :pub, updated_at = :now",
          ExpressionAttributeValues: {
            ":pub": PUBLIC_STATUS_LABELS[input.new_status],
            ":now": now,
          },
        },
      });
    }

    if (input.note) {
      const noteRecord: CoordinatorNoteRecord = {
        note_id: `note_${randomUUID().slice(0, 12)}`,
        incident_id: existing.incident_id,
        event_id: existing.event_id,
        author_id: input.actor_id,
        actor_mode: input.actor_mode,
        text: input.note,
        created_at: now,
      };
      transactItems.push({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${existing.incident_id}`,
            SK: `NOTE#${now}#${noteRecord.note_id}`,
            entity_type: "COORDINATOR_NOTE",
            ...noteRecord,
          },
        },
      });
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }

    return this.getIncidentDetail(existing.event_id, existing.incident_id);
  }

  async updateIncidentPriority(
    input: UpdateIncidentPriorityInput
  ): Promise<IncidentDetail | null> {
    const existingDetail = await this.findIncidentDetailById(input.incident_id);
    if (!existingDetail) return null;

    const existing = existingDetail.incident;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    const now = new Date().toISOString();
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

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: {
                  PK: `EVENT#${existing.event_id}`,
                  SK: `INCIDENT#${existing.incident_id}`,
                },
                UpdateExpression:
                  "SET priority = :priority, updated_at = :now, #version = :nextVer",
                ConditionExpression:
                  "#version = :expectedVer AND attribute_exists(PK)",
                ExpressionAttributeNames: { "#version": "version" },
                ExpressionAttributeValues: {
                  ":priority": input.priority,
                  ":now": now,
                  ":nextVer": existing.version + 1,
                  ":expectedVer": input.expected_version,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `INCIDENT#${existing.incident_id}`,
                  SK: `HIST#${now}#${historyEntry.history_id}`,
                  entity_type: "INCIDENT_HISTORY",
                  ...historyEntry,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `EVENT#${existing.event_id}`,
                  SK: `AUDIT#${now}#${historyEntry.history_id}`,
                  entity_type: "EVENT_AUDIT",
                  ...historyEntry,
                },
              },
            },
          ],
        })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }

    return this.getIncidentDetail(existing.event_id, existing.incident_id);
  }

  async addCoordinatorNote(
    input: AddCoordinatorNoteInput
  ): Promise<{
    note: CoordinatorNoteRecord;
    history: IncidentHistoryRecord;
    detail: IncidentDetail;
  } | null> {
    const existingDetail = await this.findIncidentDetailById(input.incident_id);
    if (!existingDetail) return null;

    const existing = existingDetail.incident;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }

    const now = new Date().toISOString();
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

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: {
                  PK: `EVENT#${existing.event_id}`,
                  SK: `INCIDENT#${existing.incident_id}`,
                },
                UpdateExpression: "SET updated_at = :now, #version = :nextVer",
                ConditionExpression:
                  "#version = :expectedVer AND attribute_exists(PK)",
                ExpressionAttributeNames: { "#version": "version" },
                ExpressionAttributeValues: {
                  ":now": now,
                  ":nextVer": existing.version + 1,
                  ":expectedVer": input.expected_version,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `INCIDENT#${existing.incident_id}`,
                  SK: `NOTE#${now}#${noteRecord.note_id}`,
                  entity_type: "COORDINATOR_NOTE",
                  ...noteRecord,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `INCIDENT#${existing.incident_id}`,
                  SK: `HIST#${now}#${historyEntry.history_id}`,
                  entity_type: "INCIDENT_HISTORY",
                  ...historyEntry,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `EVENT#${existing.event_id}`,
                  SK: `AUDIT#${now}#${historyEntry.history_id}`,
                  entity_type: "EVENT_AUDIT",
                  ...historyEntry,
                },
              },
            },
          ],
        })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }

    const updatedDetail = await this.getIncidentDetail(
      existing.event_id,
      existing.incident_id
    );
    if (!updatedDetail) return null;
    return {
      note: noteRecord,
      history: historyEntry,
      detail: updatedDetail,
    };
  }

  async listResponders(eventId: string): Promise<ResponderRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `EVENT#${eventId}`,
          ":sk": "RESPONDER#",
        },
      })
    );
    return (res.Items ?? []) as ResponderRecord[];
  }

  async createResponder(
    eventId: string,
    input: CreateResponderInput
  ): Promise<ResponderRecord> {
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
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `EVENT#${eventId}`,
          SK: `RESPONDER#${responder.responder_id}`,
          GSI2PK: `RESPONDER#${responder.responder_id}`,
          GSI2SK: "META",
          entity_type: "RESPONDER",
          ...responder,
        },
      })
    );
    return responder;
  }

  async getResponder(responderId: string): Promise<ResponderRecord | null> {
    return this.getResponderById(responderId);
  }

  private async getResponderById(
    responderId: string
  ): Promise<ResponderRecord | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI2",
        KeyConditionExpression: "GSI2PK = :pk AND GSI2SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `RESPONDER#${responderId}`,
          ":sk": "META",
        },
        Limit: 1,
      })
    );
    return (res.Items?.[0] as ResponderRecord | undefined) ?? null;
  }

  async updateResponderStatus(
    responderId: string,
    status: ResponderStatus
  ): Promise<ResponderRecord | null> {
    const existing = await this.getResponderById(responderId);
    if (!existing) return null;
    if (existing.active_assignment_id && status !== "BUSY") {
      throw new DomainRuleError(
        "RESPONDER_HAS_ACTIVE_ASSIGNMENT",
        "Cannot change status while responder has an active assignment"
      );
    }
    const now = new Date().toISOString();
    const updated: ResponderRecord = { ...existing, status, updated_at: now };
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: {
          PK: `EVENT#${existing.event_id}`,
          SK: `RESPONDER#${existing.responder_id}`,
        },
        UpdateExpression: "SET #status = :status, updated_at = :now",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":status": status, ":now": now },
      })
    );
    return updated;
  }

  async assignIncident(
    input: AssignIncidentInput
  ): Promise<IncidentDetail | null> {
    const rawIncident = await this.findRawIncidentRecord(input.incident_id);
    if (!rawIncident) return null;
    const detail = await this.getIncidentDetail(
      rawIncident.event_id,
      rawIncident.incident_id
    );
    if (!detail) return null;
    const incident = rawIncident;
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
    const responder = await this.getResponderById(input.responder_id);
    if (!responder || responder.event_id !== incident.event_id) {
      throw new DomainRuleError(
        "RESPONDER_NOT_FOUND",
        "Responder not found for this event"
      );
    }
    if (responder.status !== "AVAILABLE") {
      throw new DomainRuleError(
        "RESPONDER_UNAVAILABLE",
        `Responder ${responder.name} is currently ${responder.status}`
      );
    }

    const activeAssignment = detail.assignments.find((a) => a.status !== "CLOSED");
    if (activeAssignment && activeAssignment.responder_id === responder.responder_id) {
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

    const historyEntry: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: incident.incident_id,
      event_id: incident.event_id,
      assignment_id: assignmentId,
      previous_status: incident.status,
      new_status: "ASSIGNED",
      previous_value: activeAssignment?.responder_name ?? incident.status,
      new_value: responder.name,
      action: activeAssignment ? "RESPONDER_REASSIGNED" : "RESPONDER_ASSIGNED",
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      note:
        input.note ??
        `${activeAssignment ? "Reassigned" : "Assigned"} to ${responder.name}`,
    };

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${incident.event_id}`,
            SK: `INCIDENT#${incident.incident_id}`,
          },
          UpdateExpression:
            "SET #status = :status, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updated_at = :now, #version = :nextVer",
          ConditionExpression: "#version = :expectedVer AND attribute_exists(PK)",
          ExpressionAttributeNames: { "#status": "status", "#version": "version" },
          ExpressionAttributeValues: {
            ":status": "ASSIGNED",
            ":gsi1pk": `EVENT#${incident.event_id}#STATUS#ASSIGNED`,
            ":gsi1sk": `${now}#${incident.incident_id}`,
            ":now": now,
            ":nextVer": incident.version + 1,
            ":expectedVer": input.expected_version,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${incident.incident_id}`,
            SK: `ASSIGN#${now}#${assignmentId}`,
            GSI2PK: `ASSIGNEE#${responder.responder_id}`,
            GSI2SK: `${now}#${incident.incident_id}`,
            entity_type: "ASSIGNMENT",
            ...newAssignment,
          },
        },
      },
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${responder.event_id}`,
            SK: `RESPONDER#${responder.responder_id}`,
          },
          UpdateExpression:
            "SET #status = :busy, active_assignment_id = :asgn, active_incident_id = :inc, updated_at = :now",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":busy": "BUSY",
            ":asgn": assignmentId,
            ":inc": incident.incident_id,
            ":now": now,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${incident.incident_id}`,
            SK: `HIST#${now}#${historyEntry.history_id}`,
            entity_type: "INCIDENT_HISTORY",
            ...historyEntry,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${incident.event_id}`,
            SK: `AUDIT#${now}#${historyEntry.history_id}`,
            entity_type: "EVENT_AUDIT",
            ...historyEntry,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `ASSIGN#${assignmentId}`,
            SK: "META",
            entity_type: "ASSIGNMENT_LOOKUP",
            assignment_id: assignmentId,
            incident_id: incident.incident_id,
            event_id: incident.event_id,
            responder_id: responder.responder_id,
            assigned_at: now,
          },
        },
      },
    ];

    if (incident.reporter_reference_hash) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: { PK: `REF#${incident.reporter_reference_hash}`, SK: "META" },
          UpdateExpression: "SET public_status = :pub, updated_at = :now",
          ExpressionAttributeValues: {
            ":pub": PUBLIC_STATUS_LABELS.ASSIGNED,
            ":now": now,
          },
        },
      });
    }

    if (activeAssignment) {
      transactItems.push(
        {
          Update: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${incident.incident_id}`,
              SK: `ASSIGN#${activeAssignment.assigned_at}#${activeAssignment.assignment_id}`,
            },
            UpdateExpression:
              "SET #status = :closed, closed_at = :now, review_note = :note",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: {
              ":closed": "CLOSED",
              ":now": now,
              ":note": `Reassigned to ${responder.name}`,
            },
          },
        },
        {
          Update: {
            TableName: this.tableName,
            Key: {
              PK: `EVENT#${incident.event_id}`,
              SK: `RESPONDER#${activeAssignment.responder_id}`,
            },
            UpdateExpression:
              "SET #status = :avail, active_assignment_id = :null, active_incident_id = :null, updated_at = :now",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: {
              ":avail": "AVAILABLE",
              ":null": null,
              ":now": now,
            },
          },
        }
      );
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }
    return this.getIncidentDetail(incident.event_id, incident.incident_id);
  }

  private async findAssignmentById(
    assignmentId: string
  ): Promise<AssignmentRecord | null> {
    const lookupRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `ASSIGN#${assignmentId}`, SK: "META" },
      })
    );
    const lookup = lookupRes.Item as
      | { incident_id?: string; assigned_at?: string }
      | undefined;
    if (!lookup?.incident_id || !lookup?.assigned_at) return null;

    const asgnRes = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          PK: `INCIDENT#${lookup.incident_id}`,
          SK: `ASSIGN#${lookup.assigned_at}#${assignmentId}`,
        },
      })
    );
    return (asgnRes.Item as AssignmentRecord | undefined) ?? null;
  }

  async listResponderAssignments(
    responderId: string
  ): Promise<ResponderAssignmentView[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI2",
        KeyConditionExpression: "GSI2PK = :pk",
        ExpressionAttributeValues: { ":pk": `ASSIGNEE#${responderId}` },
        ScanIndexForward: false,
      })
    );
    const items = (res.Items ?? []) as AssignmentRecord[];
    const views: ResponderAssignmentView[] = [];
    for (const a of items) {
      const [detail, evt] = await Promise.all([
        this.getIncidentDetail(a.event_id, a.incident_id),
        this.getEvent(a.event_id),
      ]);
      if (detail) {
        views.push({
          assignment: a,
          is_overdue: isAssignmentOverdue(a),
          event_name: evt?.name ?? "Event",
          incident: detail.incident,
          zone: detail.zone,
          original_description:
            detail.reports[0]?.original_text ?? detail.incident.summary,
        });
      }
    }
    return views;
  }

  async acknowledgeAssignment(
    assignmentId: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null> {
    const existing = await this.findAssignmentById(assignmentId);
    if (!existing) return null;
    if (existing.status !== "ASSIGNED") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Cannot acknowledge assignment in status ${existing.status}`
      );
    }
    const now = new Date().toISOString();
    const [detail, evt] = await Promise.all([
      this.getIncidentDetail(existing.event_id, existing.incident_id),
      this.getEvent(existing.event_id),
    ]);
    if (!detail) return null;
    const hist: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      assignment_id: existing.assignment_id,
      previous_status: detail.incident.status,
      new_status: detail.incident.status,
      previous_value: "ASSIGNED",
      new_value: "ACKNOWLEDGED",
      action: "ASSIGNMENT_ACKNOWLEDGED",
      actor_id: existing.responder_id,
      actor_role: "RESPONDER",
      actor_mode: actorMode,
      timestamp: now,
      note: `Acknowledged by ${existing.responder_name}`,
    };
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: this.tableName,
              Key: {
                PK: `INCIDENT#${existing.incident_id}`,
                SK: `ASSIGN#${existing.assigned_at}#${existing.assignment_id}`,
              },
              UpdateExpression: "SET #status = :ack, acknowledged_at = :now",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: { ":ack": "ACKNOWLEDGED", ":now": now },
            },
          },
          {
            Update: {
              TableName: this.tableName,
              Key: {
                PK: `EVENT#${existing.event_id}`,
                SK: `INCIDENT#${existing.incident_id}`,
              },
              UpdateExpression: "SET updated_at = :now, #version = :nextVer",
              ExpressionAttributeNames: { "#version": "version" },
              ExpressionAttributeValues: {
                ":now": now,
                ":nextVer": detail.incident.version + 1,
              },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `INCIDENT#${existing.incident_id}`,
                SK: `HIST#${now}#${hist.history_id}`,
                entity_type: "INCIDENT_HISTORY",
                ...hist,
              },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `EVENT#${existing.event_id}`,
                SK: `AUDIT#${now}#${hist.history_id}`,
                entity_type: "EVENT_AUDIT",
                ...hist,
              },
            },
          },
        ],
      })
    );
    const updated = { ...existing, status: "ACKNOWLEDGED" as const, acknowledged_at: now };
    return {
      assignment: updated,
      is_overdue: false,
      event_name: evt?.name ?? "Event",
      incident: { ...detail.incident, updated_at: now, version: detail.incident.version + 1 },
      zone: detail.zone,
      original_description:
        detail.reports[0]?.original_text ?? detail.incident.summary,
    };
  }

  async startAssignmentWork(
    assignmentId: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null> {
    const existing = await this.findAssignmentById(assignmentId);
    if (!existing) return null;
    if (existing.status !== "ACKNOWLEDGED") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Assignment must be ACKNOWLEDGED before starting work`
      );
    }
    const now = new Date().toISOString();
    const [rawIncident, detail, evt] = await Promise.all([
      this.getRawIncidentRecord(existing.event_id, existing.incident_id),
      this.getIncidentDetail(existing.event_id, existing.incident_id),
      this.getEvent(existing.event_id),
    ]);
    if (!rawIncident || !detail) return null;
    const hist: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      assignment_id: existing.assignment_id,
      previous_status: rawIncident.status,
      new_status: "IN_PROGRESS",
      previous_value: rawIncident.status,
      new_value: "IN_PROGRESS",
      action: "WORK_STARTED",
      actor_id: existing.responder_id,
      actor_role: "RESPONDER",
      actor_mode: actorMode,
      timestamp: now,
      note: `Work started by ${existing.responder_name}`,
    };
    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `INCIDENT#${existing.incident_id}`,
            SK: `ASSIGN#${existing.assigned_at}#${existing.assignment_id}`,
          },
          UpdateExpression: "SET #status = :prog, started_at = :now",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":prog": "IN_PROGRESS", ":now": now },
        },
      },
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${existing.event_id}`,
            SK: `INCIDENT#${existing.incident_id}`,
          },
          UpdateExpression:
            "SET #status = :prog, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updated_at = :now, #version = :nextVer",
          ExpressionAttributeNames: { "#status": "status", "#version": "version" },
          ExpressionAttributeValues: {
            ":prog": "IN_PROGRESS",
            ":gsi1pk": `EVENT#${existing.event_id}#STATUS#IN_PROGRESS`,
            ":gsi1sk": `${now}#${existing.incident_id}`,
            ":now": now,
            ":nextVer": rawIncident.version + 1,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${existing.incident_id}`,
            SK: `HIST#${now}#${hist.history_id}`,
            entity_type: "INCIDENT_HISTORY",
            ...hist,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${existing.event_id}`,
            SK: `AUDIT#${now}#${hist.history_id}`,
            entity_type: "EVENT_AUDIT",
            ...hist,
          },
        },
      },
    ];
    if (rawIncident.reporter_reference_hash) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: { PK: `REF#${rawIncident.reporter_reference_hash}`, SK: "META" },
          UpdateExpression: "SET public_status = :pub, updated_at = :now",
          ExpressionAttributeValues: {
            ":pub": PUBLIC_STATUS_LABELS.IN_PROGRESS,
            ":now": now,
          },
        },
      });
    }
    await this.docClient.send(
      new TransactWriteCommand({ TransactItems: transactItems })
    );
    const updated = { ...existing, status: "IN_PROGRESS" as const, started_at: now };
    return {
      assignment: updated,
      is_overdue: false,
      event_name: evt?.name ?? "Event",
      incident: {
        ...detail.incident,
        status: "IN_PROGRESS",
        updated_at: now,
        version: rawIncident.version + 1,
      },
      zone: detail.zone,
      original_description:
        detail.reports[0]?.original_text ?? detail.incident.summary,
    };
  }

  async submitAssignmentCompletion(
    assignmentId: string,
    resolutionNotes: string,
    actorMode: "local_dev" | "cognito"
  ): Promise<ResponderAssignmentView | null> {
    const existing = await this.findAssignmentById(assignmentId);
    if (!existing) return null;
    if (existing.status !== "IN_PROGRESS") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        `Assignment must be IN_PROGRESS before submitting completion`
      );
    }
    const now = new Date().toISOString();
    const [detail, evt] = await Promise.all([
      this.getIncidentDetail(existing.event_id, existing.incident_id),
      this.getEvent(existing.event_id),
    ]);
    if (!detail) return null;
    const hist: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      assignment_id: existing.assignment_id,
      previous_status: detail.incident.status,
      new_status: detail.incident.status,
      previous_value: "IN_PROGRESS",
      new_value: "COMPLETION_SUBMITTED",
      action: "COMPLETION_SUBMITTED",
      actor_id: existing.responder_id,
      actor_role: "RESPONDER",
      actor_mode: actorMode,
      timestamp: now,
      note: `Completion submitted by ${existing.responder_name}: ${resolutionNotes}`,
    };
    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: this.tableName,
              Key: {
                PK: `INCIDENT#${existing.incident_id}`,
                SK: `ASSIGN#${existing.assigned_at}#${existing.assignment_id}`,
              },
              UpdateExpression:
                "SET #status = :sub, completion_submitted_at = :now, resolution_notes = :notes",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: {
                ":sub": "COMPLETION_SUBMITTED",
                ":now": now,
                ":notes": resolutionNotes,
              },
            },
          },
          {
            Update: {
              TableName: this.tableName,
              Key: {
                PK: `EVENT#${existing.event_id}`,
                SK: `INCIDENT#${existing.incident_id}`,
              },
              UpdateExpression: "SET updated_at = :now, #version = :nextVer",
              ExpressionAttributeNames: { "#version": "version" },
              ExpressionAttributeValues: {
                ":now": now,
                ":nextVer": detail.incident.version + 1,
              },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `INCIDENT#${existing.incident_id}`,
                SK: `HIST#${now}#${hist.history_id}`,
                entity_type: "INCIDENT_HISTORY",
                ...hist,
              },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `EVENT#${existing.event_id}`,
                SK: `AUDIT#${now}#${hist.history_id}`,
                entity_type: "EVENT_AUDIT",
                ...hist,
              },
            },
          },
        ],
      })
    );
    const updated = {
      ...existing,
      status: "COMPLETION_SUBMITTED" as const,
      completion_submitted_at: now,
      resolution_notes: resolutionNotes,
    };
    return {
      assignment: updated,
      is_overdue: false,
      event_name: evt?.name ?? "Event",
      incident: { ...detail.incident, updated_at: now, version: detail.incident.version + 1 },
      zone: detail.zone,
      original_description:
        detail.reports[0]?.original_text ?? detail.incident.summary,
    };
  }

  async reviewAssignmentCompletion(
    input: ReviewCompletionInput
  ): Promise<IncidentDetail | null> {
    const rawIncident = await this.findRawIncidentRecord(input.incident_id);
    if (!rawIncident) return null;
    const detail = await this.getIncidentDetail(
      rawIncident.event_id,
      rawIncident.incident_id
    );
    if (!detail) return null;
    const incident = rawIncident;
    if (incident.version !== input.expected_version) {
      throw new VersionConflictError();
    }
    const assignment = detail.assignments.find(
      (a) => a.assignment_id === input.assignment_id
    );
    if (!assignment) {
      throw new DomainRuleError(
        "ASSIGNMENT_NOT_FOUND",
        "Assignment not found for this incident"
      );
    }
    if (assignment.status !== "COMPLETION_SUBMITTED") {
      throw new DomainRuleError(
        "INVALID_ASSIGNMENT_TRANSITION",
        "Assignment is not awaiting completion review"
      );
    }

    const now = new Date().toISOString();
    const isApprove = input.decision === "APPROVE";
    const hist: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: incident.incident_id,
      event_id: incident.event_id,
      assignment_id: assignment.assignment_id,
      previous_status: incident.status,
      new_status: isApprove ? "RESOLVED" : incident.status,
      previous_value: isApprove ? incident.status : "COMPLETION_SUBMITTED",
      new_value: isApprove ? "RESOLVED" : "IN_PROGRESS",
      action: isApprove ? "COMPLETION_APPROVED" : "COMPLETION_REJECTED",
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      ...(isApprove
        ? input.note
          ? { note: input.note }
          : {}
        : input.note
          ? { reason: input.note }
          : {}),
    };

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${incident.event_id}`,
            SK: `INCIDENT#${incident.incident_id}`,
          },
          UpdateExpression: isApprove
            ? "SET #status = :resolved, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updated_at = :now, #version = :nextVer"
            : "SET updated_at = :now, #version = :nextVer",
          ConditionExpression: "#version = :expectedVer AND attribute_exists(PK)",
          ExpressionAttributeNames: isApprove
            ? { "#status": "status", "#version": "version" }
            : { "#version": "version" },
          ExpressionAttributeValues: {
            ...(isApprove
              ? {
                  ":resolved": "RESOLVED",
                  ":gsi1pk": `EVENT#${incident.event_id}#STATUS#RESOLVED`,
                  ":gsi1sk": `${now}#${incident.incident_id}`,
                }
              : {}),
            ":now": now,
            ":nextVer": incident.version + 1,
            ":expectedVer": input.expected_version,
          },
        },
      },
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `INCIDENT#${incident.incident_id}`,
            SK: `ASSIGN#${assignment.assigned_at}#${assignment.assignment_id}`,
          },
          UpdateExpression: isApprove
            ? "SET #status = :closed, closed_at = :now, reviewed_by = :actor, review_decision = :dec" +
              (input.note ? ", review_note = :note" : "")
            : "SET #status = :prog, reviewed_by = :actor, review_decision = :dec, review_note = :note REMOVE completion_submitted_at",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ...(isApprove
              ? {
                  ":closed": "CLOSED",
                  ":now": now,
                  ...(input.note ? { ":note": input.note } : {}),
                }
              : { ":prog": "IN_PROGRESS", ":note": input.note ?? "" }),
            ":actor": input.actor_id,
            ":dec": input.decision,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${incident.incident_id}`,
            SK: `HIST#${now}#${hist.history_id}`,
            entity_type: "INCIDENT_HISTORY",
            ...hist,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${incident.event_id}`,
            SK: `AUDIT#${now}#${hist.history_id}`,
            entity_type: "EVENT_AUDIT",
            ...hist,
          },
        },
      },
    ];

    if (isApprove) {
      transactItems.push({
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${incident.event_id}`,
            SK: `RESPONDER#${assignment.responder_id}`,
          },
          UpdateExpression:
            "SET #status = :avail, active_assignment_id = :null, active_incident_id = :null, updated_at = :now",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":avail": "AVAILABLE",
            ":null": null,
            ":now": now,
          },
        },
      });
      if (incident.reporter_reference_hash) {
        transactItems.push({
          Update: {
            TableName: this.tableName,
            Key: { PK: `REF#${incident.reporter_reference_hash}`, SK: "META" },
            UpdateExpression: "SET public_status = :pub, updated_at = :now",
            ExpressionAttributeValues: {
              ":pub": PUBLIC_STATUS_LABELS.RESOLVED,
              ":now": now,
            },
          },
        });
      }
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }
    return this.getIncidentDetail(incident.event_id, incident.incident_id);
  }

  async listEventAuditHistory(
    eventId: string,
    filters?: ListAuditFilters
  ): Promise<IncidentHistoryRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :sk)",
        ExpressionAttributeValues: {
          ":pk": `EVENT#${eventId}`,
          ":sk": "AUDIT#",
        },
        ScanIndexForward: false,
      })
    );
    let results = (res.Items ?? []) as IncidentHistoryRecord[];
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
    return results;
  }

  async listLocalUsers(): Promise<LocalUserRecord[]> {
    return [];
  }

  async getLocalUserById(): Promise<LocalUserRecord | null> {
    return null;
  }

  async grantEventAccessToUser(): Promise<void> {
    // In AWS Cognito mode, event memberships are managed via Cognito/USER#PROFILE
  }

  async listEventAiAnalyses(eventId: string): Promise<AiAnalysisRecord[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": `EVENT#${eventId}#AI` },
      })
    );
    return (res.Items ?? []) as AiAnalysisRecord[];
  }

  async saveAiAnalysis(
    record: AiAnalysisRecord,
    retryActor?: { actor_id: string; actor_mode: "local_dev" | "cognito" }
  ): Promise<void> {
    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `REPORT#${record.report_id}`,
            SK: `AI#${record.analysis_id}`,
            entity_type: "AI_ANALYSIS",
            ...record,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${record.incident_id}`,
            SK: "AI#LATEST",
            GSI1PK: `EVENT#${record.event_id}#AI`,
            GSI1SK: `${record.processed_at}#${record.incident_id}`,
            entity_type: "AI_ANALYSIS",
            ...record,
          },
        },
      },
    ];

    if (retryActor) {
      const detail = await this.findIncidentDetailById(record.incident_id);
      if (detail) {
        const hist: IncidentHistoryRecord = {
          history_id: `hist_${randomUUID().slice(0, 12)}`,
          incident_id: record.incident_id,
          event_id: record.event_id,
          previous_status: detail.incident.status,
          new_status: detail.incident.status,
          previous_value: detail.incident.status,
          new_value: record.status,
          action: "AI_ANALYSIS_RETRIED",
          actor_id: retryActor.actor_id,
          actor_role: "COORDINATOR",
          actor_mode: retryActor.actor_mode,
          timestamp: record.processed_at,
          note: `AI analysis (${record.provider}/${record.model_id}): ${record.status}`,
        };
        transactItems.push(
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `INCIDENT#${record.incident_id}`,
                SK: `HIST#${record.processed_at}#${hist.history_id}`,
                entity_type: "INCIDENT_HISTORY",
                ...hist,
              },
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `EVENT#${record.event_id}`,
                SK: `AUDIT#${record.processed_at}#${hist.history_id}`,
                entity_type: "EVENT_AUDIT",
                ...hist,
              },
            },
          }
        );
      }
    }

    await this.docClient.send(
      new TransactWriteCommand({ TransactItems: transactItems })
    );
  }

  async reviewAiAnalysis(
    input: ReviewAiAnalysisInput
  ): Promise<IncidentDetail | null> {
    const detail = await this.findIncidentDetailById(input.incident_id);
    if (!detail) return null;
    const existing = detail.incident;
    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }
    const aiRecord = detail.ai_analysis;
    if (!aiRecord) {
      throw new DomainRuleError(
        "AI_ANALYSIS_NOT_FOUND",
        "No AI analysis record found for this incident"
      );
    }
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

    const reviewStatus =
      input.decision === "ACCEPT"
        ? "ACCEPTED"
        : input.decision === "MODIFY"
          ? "MODIFIED"
          : "REJECTED";
    const action =
      input.decision === "ACCEPT"
        ? "AI_SUGGESTION_ACCEPTED"
        : input.decision === "MODIFY"
          ? "AI_SUGGESTION_MODIFIED"
          : "AI_SUGGESTION_REJECTED";

    const hist: IncidentHistoryRecord = {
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
    };

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tableName,
                Key: {
                  PK: `EVENT#${existing.event_id}`,
                  SK: `INCIDENT#${existing.incident_id}`,
                },
                UpdateExpression:
                  "SET category = :cat, priority = :prio, updated_at = :now, #version = :nextVer",
                ConditionExpression:
                  "#version = :expectedVer AND attribute_exists(PK)",
                ExpressionAttributeNames: { "#version": "version" },
                ExpressionAttributeValues: {
                  ":cat": newCategory,
                  ":prio": newPriority,
                  ":now": now,
                  ":nextVer": existing.version + 1,
                  ":expectedVer": input.expected_version,
                },
              },
            },
            {
              Update: {
                TableName: this.tableName,
                Key: {
                  PK: `INCIDENT#${existing.incident_id}`,
                  SK: "AI#LATEST",
                },
                UpdateExpression:
                  "SET review_status = :rs, reviewed_by = :rb, reviewed_at = :now" +
                  (input.note ? ", review_note = :rnote" : ""),
                ExpressionAttributeValues: {
                  ":rs": reviewStatus,
                  ":rb": input.actor_id,
                  ":now": now,
                  ...(input.note ? { ":rnote": input.note } : {}),
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `INCIDENT#${existing.incident_id}`,
                  SK: `HIST#${now}#${hist.history_id}`,
                  entity_type: "INCIDENT_HISTORY",
                  ...hist,
                },
              },
            },
            {
              Put: {
                TableName: this.tableName,
                Item: {
                  PK: `EVENT#${existing.event_id}`,
                  SK: `AUDIT#${now}#${hist.history_id}`,
                  entity_type: "EVENT_AUDIT",
                  ...hist,
                },
              },
            },
          ],
        })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }

    return this.getIncidentDetail(existing.event_id, existing.incident_id);
  }

  async linkOrSeparateIncidents(
    input: LinkIncidentInput
  ): Promise<IncidentDetail | null> {
    const existing = await this.findRawIncidentRecord(input.incident_id);
    if (!existing) return null;

    if (existing.version !== input.expected_version) {
      throw new VersionConflictError();
    }
    if (input.target_incident_id === input.incident_id) {
      throw new DomainRuleError(
        "SELF_LINK_NOT_ALLOWED",
        "An incident cannot be linked to itself"
      );
    }

    const target = await this.findRawIncidentRecord(input.target_incident_id);
    if (!target) {
      throw new DomainRuleError(
        "TARGET_INCIDENT_NOT_FOUND",
        "Target incident not found"
      );
    }
    if (target.event_id !== existing.event_id) {
      throw new DomainRuleError(
        "CROSS_EVENT_LINK_FORBIDDEN",
        "Cannot link incidents from different events"
      );
    }

    const existingDetail = await this.getIncidentDetail(
      existing.event_id,
      existing.incident_id
    );
    const existingLink = existingDetail?.linked_incidents?.find(
      (l) => l.incident_id === target.incident_id
    );

    const now = new Date().toISOString();
    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]
    > = [
      {
        Update: {
          TableName: this.tableName,
          Key: {
            PK: `EVENT#${existing.event_id}`,
            SK: `INCIDENT#${existing.incident_id}`,
          },
          UpdateExpression: "SET updated_at = :now, #version = :nextVer",
          ConditionExpression: "#version = :expectedVer AND attribute_exists(PK)",
          ExpressionAttributeNames: { "#version": "version" },
          ExpressionAttributeValues: {
            ":now": now,
            ":nextVer": existing.version + 1,
            ":expectedVer": input.expected_version,
          },
        },
      },
    ];

    let action = "";
    let newValue = "";
    let noteText = input.note;

    if (input.relationship_type === "SEPARATE") {
      action = "INCIDENT_MARKED_SEPARATE";
      newValue = "SEPARATE";
      noteText =
        noteText ??
        `Marked ${target.reference_code} (${target.incident_id}) as separate`;

      transactItems.push(
        {
          Delete: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${existing.incident_id}`,
              SK: `LINK#INC#${target.incident_id}`,
            },
          },
        },
        {
          Delete: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${target.incident_id}`,
              SK: `LINK#INC#${existing.incident_id}`,
            },
          },
        },
        {
          Delete: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${existing.incident_id}`,
              SK: `LINK#REPORT#${target.primary_report_id}`,
            },
          },
        },
        {
          Delete: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${target.incident_id}`,
              SK: `LINK#REPORT#${existing.primary_report_id}`,
            },
          },
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              PK: `INCIDENT#${existing.incident_id}`,
              SK: `SEP#INC#${target.incident_id}`,
              entity_type: "SEPARATED_INCIDENT",
              incident_id: existing.incident_id,
              target_incident_id: target.incident_id,
              event_id: existing.event_id,
              created_by: input.actor_id,
              created_at: now,
              ...(input.note ? { note: input.note } : {}),
            },
          },
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              PK: `INCIDENT#${target.incident_id}`,
              SK: `SEP#INC#${existing.incident_id}`,
              entity_type: "SEPARATED_INCIDENT",
              incident_id: target.incident_id,
              target_incident_id: existing.incident_id,
              event_id: existing.event_id,
              created_by: input.actor_id,
              created_at: now,
              ...(input.note ? { note: input.note } : {}),
            },
          },
        }
      );
    } else {
      if (existingLink && existingLink.relationship_type === input.relationship_type) {
        throw new DomainRuleError(
          "DUPLICATE_LINK",
          `Incident is already linked to ${target.reference_code} as ${input.relationship_type}`
        );
      }

      action =
        input.relationship_type === "DUPLICATE"
          ? "INCIDENT_CONFIRMED_DUPLICATE"
          : "INCIDENT_LINKED_RELATED";
      newValue = input.relationship_type;
      noteText =
        noteText ??
        `Linked ${target.reference_code} (${target.incident_id}) as ${input.relationship_type}`;

      transactItems.push(
        {
          Delete: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${existing.incident_id}`,
              SK: `SEP#INC#${target.incident_id}`,
            },
          },
        },
        {
          Delete: {
            TableName: this.tableName,
            Key: {
              PK: `INCIDENT#${target.incident_id}`,
              SK: `SEP#INC#${existing.incident_id}`,
            },
          },
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              PK: `INCIDENT#${existing.incident_id}`,
              SK: `LINK#INC#${target.incident_id}`,
              entity_type: "INCIDENT_LINK",
              incident_id: existing.incident_id,
              target_incident_id: target.incident_id,
              event_id: existing.event_id,
              relationship_type: input.relationship_type,
              created_by: input.actor_id,
              created_at: now,
              ...(input.note ? { note: input.note } : {}),
            },
          },
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              PK: `INCIDENT#${target.incident_id}`,
              SK: `LINK#INC#${existing.incident_id}`,
              entity_type: "INCIDENT_LINK",
              incident_id: target.incident_id,
              target_incident_id: existing.incident_id,
              event_id: existing.event_id,
              relationship_type: input.relationship_type,
              created_by: input.actor_id,
              created_at: now,
              ...(input.note ? { note: input.note } : {}),
            },
          },
        },
        {
          Put: {
            TableName: this.tableName,
            Item: {
              PK: `INCIDENT#${existing.incident_id}`,
              SK: `LINK#REPORT#${target.primary_report_id}`,
              entity_type: "REPORT_INCIDENT_LINK",
              incident_id: existing.incident_id,
              report_id: target.primary_report_id,
              event_id: existing.event_id,
              relationship_type: input.relationship_type,
              created_at: now,
            },
          },
        }
      );
    }

    const hist: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      previous_status: existing.status,
      new_status: existing.status,
      previous_value: target.reference_code,
      new_value: newValue,
      action,
      actor_id: input.actor_id,
      actor_role: "COORDINATOR",
      actor_mode: input.actor_mode,
      timestamp: now,
      note: noteText,
    };

    transactItems.push(
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `INCIDENT#${existing.incident_id}`,
            SK: `HIST#${now}#${hist.history_id}`,
            entity_type: "INCIDENT_HISTORY",
            ...hist,
          },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `EVENT#${existing.event_id}`,
            SK: `AUDIT#${now}#${hist.history_id}`,
            entity_type: "EVENT_AUDIT",
            ...hist,
          },
        },
      }
    );

    try {
      await this.docClient.send(
        new TransactWriteCommand({ TransactItems: transactItems })
      );
    } catch (err: unknown) {
      if (
        typeof err === "object" &&
        err !== null &&
        "name" in err &&
        err.name === "TransactionCanceledException"
      ) {
        throw new VersionConflictError();
      }
      throw err;
    }

    return this.getIncidentDetail(existing.event_id, existing.incident_id);
  }

  async findUserProfileByCognitoSub(
    cognitoSub: string
  ): Promise<UserProfileRecord | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI2",
        KeyConditionExpression: "GSI2PK = :pk AND GSI2SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `COGNITO#${cognitoSub}`,
          ":sk": "PROFILE",
        },
        Limit: 1,
      })
    );
    return (res.Items?.[0] as UserProfileRecord | undefined) ?? null;
  }

  async upsertUserProfile(
    profile: UserProfileRecord
  ): Promise<UserProfileRecord> {
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `USER#${profile.user_id}`,
          SK: "PROFILE",
          GSI2PK: `COGNITO#${profile.cognito_subject}`,
          GSI2SK: "PROFILE",
          entity_type: "USER_PROFILE",
          ...profile,
        },
      })
    );
    return profile;
  }

  async getPublicStatus(
    referenceHash: string,
    referenceCode: string
  ): Promise<PublicStatusResult | null> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `REF#${referenceHash}`, SK: "META" },
      })
    );
    const ref = res.Item as
      | { event_id: string; public_status: string; updated_at: string }
      | undefined;
    if (!ref) return null;
    const event = await this.getEvent(ref.event_id);
    return {
      reference_code: referenceCode,
      public_status: ref.public_status,
      updated_at: ref.updated_at,
      event_name: event?.name ?? "Event",
    };
  }
}
