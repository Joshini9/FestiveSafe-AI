import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import {
  authenticateRequest,
  requireEventAccess,
  requireRole,
} from "../auth/middleware.js";
import { AuthError } from "../auth/types.js";
import { getAllowedNextStatuses } from "../domain/lifecycle.js";
import { enrichDetailWithMediaUrls } from "./incidents.js";
import {
  createResponderSchema,
  submitCompletionSchema,
  updateResponderStatusSchema,
} from "../domain/validation.js";
import { getRepository } from "../repositories/index.js";
import { DomainRuleError } from "../repositories/repository.js";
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

    // GET /events/{eventId}/responders — EVENT_ADMIN or COORDINATOR + event access
    const listMatch = rawPath.match(/^\/events\/([^/]+)\/responders$/);
    if (method === "GET" && listMatch) {
      requireRole(auth, ["EVENT_ADMIN", "COORDINATOR"]);
      const eventId = decodeURIComponent(listMatch[1]!);
      requireEventAccess(auth, eventId);
      const evt = await repo.getEvent(eventId);
      if (!evt) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }
      const responders = await repo.listResponders(eventId);
      return jsonResponse(200, { responders });
    }

    // POST /events/{eventId}/responders — EVENT_ADMIN only + event access
    if (method === "POST" && listMatch) {
      requireRole(auth, ["EVENT_ADMIN"]);
      const eventId = decodeURIComponent(listMatch[1]!);
      requireEventAccess(auth, eventId);
      const evt = await repo.getEvent(eventId);
      if (!evt) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }
      const parsed = parseAndValidateBody(event, createResponderSchema);
      if (!parsed.ok) return parsed.response;
      const responder = await repo.createResponder(eventId, parsed.data);
      return jsonResponse(201, { responder });
    }

    // PATCH /responders/{responderId}/status — EVENT_ADMIN only
    const statusMatch = rawPath.match(/^\/responders\/([^/]+)\/status$/);
    if (method === "PATCH" && statusMatch) {
      requireRole(auth, ["EVENT_ADMIN"]);
      const responderId = decodeURIComponent(statusMatch[1]!);
      const parsed = parseAndValidateBody(event, updateResponderStatusSchema);
      if (!parsed.ok) return parsed.response;
      const responder = await repo.updateResponderStatus(
        responderId,
        parsed.data.status
      );
      if (!responder) {
        return errorResponse(404, "RESPONDER_NOT_FOUND", "Responder not found");
      }
      requireEventAccess(auth, responder.event_id);
      return jsonResponse(200, { responder });
    }

    // GET /responders/{responderId}/assignments — RESPONDER (own only) or COORDINATOR/EVENT_ADMIN
    const assignmentsMatch = rawPath.match(
      /^\/responders\/([^/]+)\/assignments$/
    );
    const incidentsMatch = rawPath.match(/^\/responders\/([^/]+)\/incidents$/);
    if (method === "GET" && incidentsMatch) {
      requireRole(auth, ["RESPONDER"]);
      const responderId = decodeURIComponent(incidentsMatch[1]!);
      if (auth.responder_id !== responderId) {
        throw new AuthError(
          403,
          "FORBIDDEN_RESPONDER_ACCESS",
          "Responders can only view reports for their own assigned events"
        );
      }

      const events = await Promise.all(
        (await repo.listEvents()).map(async (eventRecord) => {
          const eventId = eventRecord.event_id;
          const responders = await repo.listResponders(eventId);
          if (
            !responders.some((responder) => responder.responder_id === responderId)
          ) {
            return [];
          }
          const incidents = await repo.listIncidents(eventId);
          return Promise.all(
            incidents.map(async (incident) => {
              const detail = await repo.getIncidentDetail(eventId, incident.incident_id);
              if (!detail) return null;
              const enriched = await enrichDetailWithMediaUrls(detail, repo.mode);
              return {
                ...enriched,
                event_name: eventRecord.name,
                allowed_next_statuses: getAllowedNextStatuses(detail.incident.status),
              };
            })
          );
        })
      );
      return jsonResponse(200, {
        incidents: events.flat().filter((item) => item !== null),
      });
    }

    if (method === "GET" && assignmentsMatch) {
      const responderId = decodeURIComponent(assignmentsMatch[1]!);
      if (auth.role === "RESPONDER") {
        if (auth.responder_id !== responderId) {
          throw new AuthError(
            403,
            "FORBIDDEN_RESPONDER_ACCESS",
            "Responders can only view their own assignments"
          );
        }
      } else {
        requireRole(auth, ["EVENT_ADMIN", "COORDINATOR"]);
      }

      const [assignments, responder] = await Promise.all([
        repo.listResponderAssignments(responderId),
        repo.getResponder(responderId),
      ]);
      // A responder's own assignment is the source of their event access.
      // Cognito event claims (and local user event membership) may not include
      // events added through incident assignment, so do not hide own assignments
      // behind that separate membership list.
      const scoped =
        auth.role === "RESPONDER"
          ? assignments
          : assignments.filter((a) =>
              auth.assigned_event_ids.includes(a.incident.event_id)
            );
      return jsonResponse(200, { responder, assignments: scoped });
    }

    // POST /assignments/{assignmentId}/acknowledge — RESPONDER (own assignment only)
    const ackMatch = rawPath.match(/^\/assignments\/([^/]+)\/acknowledge$/);
    if (method === "POST" && ackMatch) {
      requireRole(auth, ["RESPONDER"]);
      const assignmentId = decodeURIComponent(ackMatch[1]!);
      const own = await repo.listResponderAssignments(auth.responder_id ?? "");
      if (!own.some((a) => a.assignment.assignment_id === assignmentId)) {
        throw new AuthError(
          403,
          "FORBIDDEN_ASSIGNMENT_ACCESS",
          "You can only acknowledge your own assignment"
        );
      }
      const view = await repo.acknowledgeAssignment(
        assignmentId,
        auth.auth_mode
      );
      if (!view) {
        return errorResponse(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
      }
      return jsonResponse(200, view);
    }

    // POST /assignments/{assignmentId}/start — RESPONDER (own assignment only)
    const startMatch = rawPath.match(/^\/assignments\/([^/]+)\/start$/);
    if (method === "POST" && startMatch) {
      requireRole(auth, ["RESPONDER"]);
      const assignmentId = decodeURIComponent(startMatch[1]!);
      const own = await repo.listResponderAssignments(auth.responder_id ?? "");
      if (!own.some((a) => a.assignment.assignment_id === assignmentId)) {
        throw new AuthError(
          403,
          "FORBIDDEN_ASSIGNMENT_ACCESS",
          "You can only start work on your own assignment"
        );
      }
      const view = await repo.startAssignmentWork(
        assignmentId,
        auth.auth_mode
      );
      if (!view) {
        return errorResponse(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
      }
      return jsonResponse(200, view);
    }

    // POST /assignments/{assignmentId}/complete — RESPONDER (own assignment only)
    const completeMatch = rawPath.match(/^\/assignments\/([^/]+)\/complete$/);
    if (method === "POST" && completeMatch) {
      requireRole(auth, ["RESPONDER"]);
      const assignmentId = decodeURIComponent(completeMatch[1]!);
      const own = await repo.listResponderAssignments(auth.responder_id ?? "");
      if (!own.some((a) => a.assignment.assignment_id === assignmentId)) {
        throw new AuthError(
          403,
          "FORBIDDEN_ASSIGNMENT_ACCESS",
          "You can only submit completion for your own assignment"
        );
      }
      const parsed = parseAndValidateBody(event, submitCompletionSchema);
      if (!parsed.ok) return parsed.response;
      const view = await repo.submitAssignmentCompletion(
        assignmentId,
        parsed.data.resolution_notes,
        auth.auth_mode
      );
      if (!view) {
        return errorResponse(404, "ASSIGNMENT_NOT_FOUND", "Assignment not found");
      }
      return jsonResponse(200, view);
    }

    return errorResponse(404, "NOT_FOUND", "Endpoint not found");
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.statusCode, err.code, err.message);
    }
    if (err instanceof DomainRuleError) {
      return errorResponse(400, err.code, err.message);
    }
    console.error("Responders handler error:", err);
    return errorResponse(500, "INTERNAL_ERROR", "An unexpected error occurred");
  }
}
