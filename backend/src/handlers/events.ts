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
import { createQrToken } from "../domain/qr.js";
import {
  createEventSchema,
  createZoneSchema,
  generateQrSchema,
  updateEventSchema,
  updateZoneSchema,
} from "../domain/validation.js";
import { getRepository } from "../repositories/index.js";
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

    // GET /events — Filter to events the authenticated user is assigned to
    if (method === "GET" && rawPath === "/events") {
      const events = await repo.listEvents();
      const permitted = events.filter((e) =>
        auth.assigned_event_ids.includes(e.event_id)
      );
      return jsonResponse(200, { events: permitted });
    }

    // POST /events — EVENT_ADMIN only
    if (method === "POST" && rawPath === "/events") {
      requireRole(auth, ["EVENT_ADMIN"]);
      const parsed = parseAndValidateBody(event, createEventSchema);
      if (!parsed.ok) return parsed.response;

      const created = await repo.createEvent({
        ...parsed.data,
        created_by: auth.user_id,
      });
      await repo.grantEventAccessToUser(auth.user_id, created.event_id);
      return jsonResponse(201, { event: created });
    }

    // PATCH /events/{eventId} — EVENT_ADMIN + event membership
    const patchEventMatch = rawPath.match(/^\/events\/([^/]+)$/);
    if (method === "PATCH" && patchEventMatch) {
      requireRole(auth, ["EVENT_ADMIN"]);
      const eventId = decodeURIComponent(patchEventMatch[1]!);
      requireEventAccess(auth, eventId);

      const parsed = parseAndValidateBody(event, updateEventSchema);
      if (!parsed.ok) return parsed.response;

      const updated = await repo.updateEvent(eventId, parsed.data);
      if (!updated) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }
      return jsonResponse(200, { event: updated });
    }

    // GET /events/{eventId}/zones — Any assigned role
    const zonesMatch = rawPath.match(/^\/events\/([^/]+)\/zones$/);
    if (method === "GET" && zonesMatch) {
      const eventId = decodeURIComponent(zonesMatch[1]!);
      requireEventAccess(auth, eventId);
      const existingEvent = await repo.getEvent(eventId);
      if (!existingEvent) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }
      const zones = await repo.listZones(eventId);
      return jsonResponse(200, { zones });
    }

    // POST /events/{eventId}/zones — EVENT_ADMIN + event membership
    if (method === "POST" && zonesMatch) {
      requireRole(auth, ["EVENT_ADMIN"]);
      const eventId = decodeURIComponent(zonesMatch[1]!);
      requireEventAccess(auth, eventId);
      const existingEvent = await repo.getEvent(eventId);
      if (!existingEvent) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }

      const parsed = parseAndValidateBody(event, createZoneSchema);
      if (!parsed.ok) return parsed.response;

      const zone = await repo.createZone(eventId, parsed.data);
      return jsonResponse(201, { zone });
    }

    // PATCH /events/{eventId}/zones/{zoneId} — EVENT_ADMIN + event membership
    const patchZoneMatch = rawPath.match(/^\/events\/([^/]+)\/zones\/([^/]+)$/);
    if (method === "PATCH" && patchZoneMatch) {
      requireRole(auth, ["EVENT_ADMIN"]);
      const eventId = decodeURIComponent(patchZoneMatch[1]!);
      const zoneId = decodeURIComponent(patchZoneMatch[2]!);
      requireEventAccess(auth, eventId);

      const parsed = parseAndValidateBody(event, updateZoneSchema);
      if (!parsed.ok) return parsed.response;

      const updated = await repo.updateZone(eventId, zoneId, parsed.data);
      if (!updated) {
        return errorResponse(404, "ZONE_NOT_FOUND", "Zone not found");
      }
      return jsonResponse(200, { zone: updated });
    }

    // POST /events/{eventId}/qr — EVENT_ADMIN + event membership
    const qrMatch = rawPath.match(/^\/events\/([^/]+)\/qr$/);
    if (method === "POST" && qrMatch) {
      requireRole(auth, ["EVENT_ADMIN"]);
      const eventId = decodeURIComponent(qrMatch[1]!);
      requireEventAccess(auth, eventId);
      const existingEvent = await repo.getEvent(eventId);
      if (!existingEvent) {
        return errorResponse(404, "EVENT_NOT_FOUND", "Event not found");
      }

      const parsed = parseAndValidateBody(event, generateQrSchema);
      if (!parsed.ok) return parsed.response;

      if (parsed.data.zone_id) {
        const zone = await repo.getZone(eventId, parsed.data.zone_id);
        if (!zone) {
          return errorResponse(404, "ZONE_NOT_FOUND", "Zone not found for event");
        }
      }

      const token = createQrToken(eventId, parsed.data.zone_id);
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      return jsonResponse(201, {
        token,
        event_id: eventId,
        zone_id: parsed.data.zone_id ?? null,
        report_url: `${appUrl.replace(/\/$/, "")}/report?qr=${encodeURIComponent(token)}`,
      });
    }

    return errorResponse(404, "NOT_FOUND", "Endpoint not found");
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.statusCode, err.code, err.message);
    }
    console.error("Events handler error:", err);
    return errorResponse(500, "INTERNAL_ERROR", "An unexpected error occurred");
  }
}
