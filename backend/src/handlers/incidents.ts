import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { randomUUID } from "crypto";
import { getAnalysisService } from "../ai/index.js";
import {
  authenticateRequest,
  requireEventAccess,
  requireRole,
} from "../auth/middleware.js";
import { AuthError } from "../auth/types.js";
import { getAllowedNextStatuses } from "../domain/lifecycle.js";
import {
  addCoordinatorNoteSchema,
  assignIncidentSchema,
  listAuditQuerySchema,
  listIncidentsQuerySchema,
  reviewAiAnalysisSchema,
  reviewCompletionSchema,
  transitionStatusSchema,
  updatePrioritySchema,
} from "../domain/validation.js";
import { getRepository } from "../repositories/index.js";
import {
  DomainRuleError,
  InvalidTransitionError,
  VersionConflictError,
} from "../repositories/repository.js";
import {
  errorResponse,
  jsonResponse,
  parseAndValidateBody,
} from "./http.js";

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const rawPath = event.rawPath;
  const repo = getRepository();

  if (method === "OPTIONS") {
    return jsonResponse(204, {});
  }

  try {
    const auth = await authenticateRequest(event);

    // GET /events/{eventId}/incidents — COORDINATOR or EVENT_ADMIN + event access
    const listMatch = rawPath.match(/^\/events\/([^/]+)\/incidents$/);
    if (method === "GET" && listMatch) {
      requireRole(auth, ["COORDINATOR", "EVENT_ADMIN"]);
      const eventId = decodeURIComponent(listMatch[1]!);
      requireEventAccess(auth, eventId);

      const evt = await repo.getEvent(eventId);
      if (!evt) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }

      const queryParsed = listIncidentsQuerySchema.safeParse(
        event.queryStringParameters ?? {}
      );
      if (!queryParsed.success) {
        return errorResponse(
          400,
          "INVALID_QUERY",
          "Invalid filter parameters",
          queryParsed.error.issues
        );
      }

      const incidents = await repo.listIncidents(eventId, queryParsed.data);
      const zones = await repo.listZones(eventId);
      const zoneById = new Map(zones.map((z) => [z.zone_id, z.name]));

      return jsonResponse(200, {
        event: {
          event_id: evt.event_id,
          name: evt.name,
          timezone: evt.timezone,
        },
        incidents: incidents.map((inc) => {
          const { reporter_reference_hash: _omit, ...safeInc } = inc;
          return {
            ...safeInc,
            zone_name: zoneById.get(inc.zone_id) ?? inc.zone_id,
          };
        }),
      });
    }

    // GET /incidents/{incidentId} — COORDINATOR or EVENT_ADMIN + event access
    const detailMatch = rawPath.match(/^\/incidents\/([^/]+)$/);
    if (method === "GET" && detailMatch) {
      requireRole(auth, ["COORDINATOR", "EVENT_ADMIN"]);
      const incidentId = decodeURIComponent(detailMatch[1]!);
      const detail = await repo.findIncidentDetailById(incidentId);
      if (!detail) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, detail.incident.event_id);
      return jsonResponse(200, {
        ...detail,
        allowed_next_statuses: getAllowedNextStatuses(detail.incident.status),
      });
    }

    // POST or PATCH /incidents/{incidentId}/status — COORDINATOR only + event access
    const statusMatch = rawPath.match(/^\/incidents\/([^/]+)\/status$/);
    if ((method === "POST" || method === "PATCH") && statusMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(statusMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const parsed = parseAndValidateBody(event, transitionStatusSchema);
      if (!parsed.ok) return parsed.response;

      const detail = await repo.transitionIncidentStatus({
        incident_id: incidentId,
        new_status: parsed.data.status,
        expected_version: parsed.data.expected_version,
        actor_id: auth.user_id,
        actor_mode: auth.auth_mode,
        reason: parsed.data.reason,
        note: parsed.data.note,
      });

      return jsonResponse(200, {
        ...detail!,
        allowed_next_statuses: getAllowedNextStatuses(detail!.incident.status),
      });
    }

    // PATCH or POST /incidents/{incidentId}/priority — COORDINATOR only + event access
    const priorityMatch = rawPath.match(/^\/incidents\/([^/]+)\/priority$/);
    if ((method === "PATCH" || method === "POST") && priorityMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(priorityMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const parsed = parseAndValidateBody(event, updatePrioritySchema);
      if (!parsed.ok) return parsed.response;

      const detail = await repo.updateIncidentPriority({
        incident_id: incidentId,
        priority: parsed.data.priority,
        expected_version: parsed.data.expected_version,
        actor_id: auth.user_id,
        actor_mode: auth.auth_mode,
        note: parsed.data.note,
      });

      return jsonResponse(200, {
        ...detail!,
        allowed_next_statuses: getAllowedNextStatuses(detail!.incident.status),
      });
    }

    // POST /incidents/{incidentId}/notes — COORDINATOR only + event access
    const notesMatch = rawPath.match(/^\/incidents\/([^/]+)\/notes$/);
    if (method === "POST" && notesMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(notesMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const parsed = parseAndValidateBody(event, addCoordinatorNoteSchema);
      if (!parsed.ok) return parsed.response;

      const res = await repo.addCoordinatorNote({
        incident_id: incidentId,
        note: parsed.data.note,
        expected_version: parsed.data.expected_version,
        actor_id: auth.user_id,
        actor_mode: auth.auth_mode,
      });

      return jsonResponse(201, {
        ...res!.detail,
        allowed_next_statuses: getAllowedNextStatuses(
          res!.detail.incident.status
        ),
      });
    }

    // POST /incidents/{incidentId}/assign — COORDINATOR only + event access
    const assignMatch = rawPath.match(/^\/incidents\/([^/]+)\/assign$/);
    if (method === "POST" && assignMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(assignMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const parsed = parseAndValidateBody(event, assignIncidentSchema);
      if (!parsed.ok) return parsed.response;

      const detail = await repo.assignIncident({
        incident_id: incidentId,
        responder_id: parsed.data.responder_id,
        expected_version: parsed.data.expected_version,
        acknowledgement_deadline_minutes:
          parsed.data.acknowledgement_deadline_minutes,
        actor_id: auth.user_id,
        actor_mode: auth.auth_mode,
        note: parsed.data.note,
      });

      return jsonResponse(200, {
        ...detail!,
        allowed_next_statuses: getAllowedNextStatuses(detail!.incident.status),
      });
    }

    // POST /incidents/{incidentId}/review-completion — COORDINATOR only + event access
    const reviewMatch = rawPath.match(
      /^\/incidents\/([^/]+)\/review-completion$/
    );
    if (method === "POST" && reviewMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(reviewMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const parsed = parseAndValidateBody(event, reviewCompletionSchema);
      if (!parsed.ok) return parsed.response;

      const detail = await repo.reviewAssignmentCompletion({
        incident_id: incidentId,
        assignment_id: parsed.data.assignment_id,
        decision: parsed.data.decision,
        expected_version: parsed.data.expected_version,
        actor_id: auth.user_id,
        actor_mode: auth.auth_mode,
        note: parsed.data.note,
      });

      return jsonResponse(200, {
        ...detail!,
        allowed_next_statuses: getAllowedNextStatuses(detail!.incident.status),
      });
    }

    // POST /incidents/{incidentId}/ai-review — COORDINATOR only + event access
    const aiReviewMatch = rawPath.match(/^\/incidents\/([^/]+)\/ai-review$/);
    if (method === "POST" && aiReviewMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(aiReviewMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const parsed = parseAndValidateBody(event, reviewAiAnalysisSchema);
      if (!parsed.ok) return parsed.response;

      const detail = await repo.reviewAiAnalysis({
        incident_id: incidentId,
        decision: parsed.data.decision,
        expected_version: parsed.data.expected_version,
        actor_id: auth.user_id,
        actor_mode: auth.auth_mode,
        category: parsed.data.category,
        priority: parsed.data.priority,
        note: parsed.data.note,
      });

      return jsonResponse(200, {
        ...detail!,
        allowed_next_statuses: getAllowedNextStatuses(detail!.incident.status),
      });
    }

    // POST /incidents/{incidentId}/ai-retry — COORDINATOR only + event access
    const aiRetryMatch = rawPath.match(/^\/incidents\/([^/]+)\/ai-retry$/);
    if (method === "POST" && aiRetryMatch) {
      requireRole(auth, ["COORDINATOR"]);
      const incidentId = decodeURIComponent(aiRetryMatch[1]!);
      const existing = await repo.findIncidentDetailById(incidentId);
      if (!existing) {
        return errorResponse(404, "INCIDENT_NOT_FOUND", "Incident not found");
      }
      requireEventAccess(auth, existing.incident.event_id);

      const primaryReport = existing.reports[0];
      if (!primaryReport) {
        return errorResponse(404, "REPORT_NOT_FOUND", "Original report not found");
      }
      const evt = await repo.getEvent(existing.incident.event_id);
      const aiResult = await getAnalysisService().analyzeIncident({
        original_text: primaryReport.original_text,
        reported_category: primaryReport.category,
        zone_name: existing.zone?.name ?? existing.incident.zone_id,
        event_name: evt?.name ?? "Event",
      });

      await repo.saveAiAnalysis(
        {
          analysis_id: `ai_${randomUUID().slice(0, 12)}`,
          report_id: primaryReport.report_id,
          incident_id: existing.incident.incident_id,
          event_id: existing.incident.event_id,
          status: aiResult.ok ? "COMPLETED" : "FAILED",
          provider: aiResult.provider,
          is_mock: aiResult.is_mock,
          model_id: aiResult.model_id,
          processed_at: aiResult.processed_at,
          ...(aiResult.ok
            ? { structured: aiResult.structured }
            : { error_message: aiResult.error_message }),
          review_status: "PENDING_REVIEW",
        },
        { actor_id: auth.user_id, actor_mode: auth.auth_mode }
      );

      const refreshed = await repo.findIncidentDetailById(incidentId);
      return jsonResponse(200, {
        ...refreshed!,
        allowed_next_statuses: getAllowedNextStatuses(refreshed!.incident.status),
      });
    }

    // GET /events/{eventId}/audit — EVENT_ADMIN or COORDINATOR + event access
    const auditMatch = rawPath.match(/^\/events\/([^/]+)\/audit$/);
    if (auditMatch) {
      if (method !== "GET") {
        return errorResponse(
          405,
          "AUDIT_IMMUTABLE",
          "Audit history is append-only and cannot be modified or deleted"
        );
      }
      requireRole(auth, ["EVENT_ADMIN", "COORDINATOR"]);
      const eventId = decodeURIComponent(auditMatch[1]!);
      requireEventAccess(auth, eventId);

      const evt = await repo.getEvent(eventId);
      if (!evt) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }
      const queryParsed = listAuditQuerySchema.safeParse(
        event.queryStringParameters ?? {}
      );
      if (!queryParsed.success) {
        return errorResponse(
          400,
          "INVALID_QUERY",
          "Invalid audit filter parameters",
          queryParsed.error.issues
        );
      }
      const history = await repo.listEventAuditHistory(
        eventId,
        queryParsed.data
      );
      return jsonResponse(200, {
        event: {
          event_id: evt.event_id,
          name: evt.name,
          timezone: evt.timezone,
        },
        history,
      });
    }

    if (rawPath.match(/^\/incidents\/([^/]+)\/history$/)) {
      if (method !== "GET") {
        return errorResponse(
          405,
          "AUDIT_IMMUTABLE",
          "Audit history is append-only and cannot be modified or deleted"
        );
      }
    }

    return errorResponse(404, "NOT_FOUND", "Endpoint not found");
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.statusCode, err.code, err.message);
    }
    if (err instanceof VersionConflictError) {
      return errorResponse(409, "VERSION_CONFLICT", err.message);
    }
    if (err instanceof InvalidTransitionError) {
      return errorResponse(400, "INVALID_STATUS_TRANSITION", err.message);
    }
    if (err instanceof DomainRuleError) {
      return errorResponse(400, err.code, err.message);
    }
    console.error("Incidents handler error:", err);
    return errorResponse(500, "INTERNAL_ERROR", "An unexpected error occurred");
  }
}
