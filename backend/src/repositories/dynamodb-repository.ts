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
import type { LocalUserRecord } from "../auth/types.js";
import {
  PUBLIC_STATUS_LABELS,
  type AiAnalysisRecord,
  type AssignmentRecord,
  type CoordinatorNoteRecord,
  type EventRecord,
  type IncidentDetail,
  type IncidentHistoryRecord,
  type IncidentRecord,
  type PublicStatusResult,
  type ReportRecord,
  type ResponderAssignmentView,
  type ResponderRecord,
  type ResponderStatus,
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

  constructor(tableName?: string, region?: string) {
    this.tableName =
      tableName || process.env.DYNAMODB_TABLE_NAME || "festivesafe-dev-core";
    const client = new DynamoDBClient({
      region: region || process.env.AWS_REGION || "ap-south-1",
    });
    this.docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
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

    await this.docClient.send(
      new TransactWriteCommand({
        TransactItems: [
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
        ],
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
    if (filters?.zone_id) items = items.filter((i) => i.zone_id === filters.zone_id);
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      items = items.filter(
        (i) =>
          i.summary.toLowerCase().includes(q) ||
          i.reference_code.toLowerCase().includes(q)
      );
    }
    return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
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

    const zone = await this.getZone(eventId, incident.zone_id);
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
    const allReports = (repRes.Items ?? []) as ReportRecord[];
    const primary = allReports.find(
      (r) => r.report_id === incident.primary_report_id
    );
    const reports = primary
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

    const incItemsRes = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": `INCIDENT#${incidentId}` },
      })
    );

    const incItems = incItemsRes.Items ?? [];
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

    const { reporter_reference_hash: _omitHash, ...safeIncident } = incident;
    return {
      incident: safeIncident,
      zone,
      reports,
      notes,
      history,
      assignments,
      ai_analysis: aiAnalysis,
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
    const existingDetail = await this.findIncidentDetailById(input.incident_id);
    if (!existingDetail) return null;

    const existing = existingDetail.incident;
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
    ];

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
    const detail = await this.findIncidentDetailById(input.incident_id);
    if (!detail) return null;
    const incident = detail.incident;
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
    ];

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

    await this.docClient.send(
      new TransactWriteCommand({ TransactItems: transactItems })
    );
    return this.getIncidentDetail(incident.event_id, incident.incident_id);
  }

  private async findAssignmentById(
    assignmentId: string
  ): Promise<AssignmentRecord | null> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI2",
        KeyConditionExpression: "begins_with(GSI2PK, :p)",
        ExpressionAttributeValues: { ":p": "ASSIGNEE#" },
      })
    ).catch(() => null);
    if (!res) return null;
    const match = (res.Items ?? []).find(
      (i) => (i as AssignmentRecord).assignment_id === assignmentId
    );
    return (match as AssignmentRecord | undefined) ?? null;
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
      const detail = await this.getIncidentDetail(a.event_id, a.incident_id);
      if (detail) {
        views.push({
          assignment: a,
          is_overdue: isAssignmentOverdue(a),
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
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: {
          PK: `INCIDENT#${existing.incident_id}`,
          SK: `ASSIGN#${existing.assigned_at}#${existing.assignment_id}`,
        },
        UpdateExpression: "SET #status = :ack, acknowledged_at = :now",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":ack": "ACKNOWLEDGED", ":now": now },
      })
    );
    const detail = await this.getIncidentDetail(
      existing.event_id,
      existing.incident_id
    );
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
    };
    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `INCIDENT#${existing.incident_id}`,
          SK: `HIST#${now}#${hist.history_id}`,
          entity_type: "INCIDENT_HISTORY",
          ...hist,
        },
      })
    );
    const updated = { ...existing, status: "ACKNOWLEDGED" as const, acknowledged_at: now };
    return {
      assignment: updated,
      is_overdue: false,
      incident: detail.incident,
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
    const detail = await this.getIncidentDetail(
      existing.event_id,
      existing.incident_id
    );
    if (!detail) return null;
    const hist: IncidentHistoryRecord = {
      history_id: `hist_${randomUUID().slice(0, 12)}`,
      incident_id: existing.incident_id,
      event_id: existing.event_id,
      assignment_id: existing.assignment_id,
      previous_status: detail.incident.status,
      new_status: "IN_PROGRESS",
      previous_value: detail.incident.status,
      new_value: "IN_PROGRESS",
      action: "WORK_STARTED",
      actor_id: existing.responder_id,
      actor_role: "RESPONDER",
      actor_mode: actorMode,
      timestamp: now,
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
              UpdateExpression: "SET #status = :prog, updated_at = :now",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: { ":prog": "IN_PROGRESS", ":now": now },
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
        ],
      })
    );
    const updated = { ...existing, status: "IN_PROGRESS" as const, started_at: now };
    return {
      assignment: updated,
      is_overdue: false,
      incident: { ...detail.incident, status: "IN_PROGRESS" },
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
    const detail = await this.getIncidentDetail(
      existing.event_id,
      existing.incident_id
    );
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
      note: resolutionNotes,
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
      incident: detail.incident,
      zone: detail.zone,
      original_description:
        detail.reports[0]?.original_text ?? detail.incident.summary,
    };
  }

  async reviewAssignmentCompletion(
    input: ReviewCompletionInput
  ): Promise<IncidentDetail | null> {
    const detail = await this.findIncidentDetailById(input.incident_id);
    if (!detail) return null;
    const incident = detail.incident;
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
      ...(input.note ? { note: input.note } : {}),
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
            ? "SET #status = :resolved, updated_at = :now, #version = :nextVer"
            : "SET updated_at = :now, #version = :nextVer",
          ConditionExpression: "#version = :expectedVer AND attribute_exists(PK)",
          ExpressionAttributeNames: isApprove
            ? { "#status": "status", "#version": "version" }
            : { "#version": "version" },
          ExpressionAttributeValues: {
            ...(isApprove ? { ":resolved": "RESOLVED" } : {}),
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
            ? "SET #status = :closed, closed_at = :now, reviewed_by = :actor, review_decision = :dec"
            : "SET #status = :prog, reviewed_by = :actor, review_decision = :dec, review_note = :note",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ...(isApprove
              ? { ":closed": "CLOSED", ":now": now }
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
    }

    await this.docClient.send(
      new TransactWriteCommand({ TransactItems: transactItems })
    );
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
                  "SET review_status = :rs, reviewed_by = :rb, reviewed_at = :now",
                ExpressionAttributeValues: {
                  ":rs": reviewStatus,
                  ":rb": input.actor_id,
                  ":now": now,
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
