import type { APIGatewayProxyEventV2 } from "aws-lambda";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handler as authHandler } from "../handlers/auth.js";
import { handler as eventsHandler } from "../handlers/events.js";
import { handler as incidentsHandler } from "../handlers/incidents.js";
import { handler as publicHandler } from "../handlers/public.js";
import { resetRepositoryForTests } from "../repositories/index.js";

function makeEvent(
  method: string,
  rawPath: string,
  body?: unknown,
  queryStringParameters?: Record<string, string>,
  token?: string
): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: `${method} ${rawPath}`,
    rawPath,
    rawQueryString: "",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    queryStringParameters,
    requestContext: {
      accountId: "test",
      apiId: "test",
      domainName: "localhost",
      domainPrefix: "localhost",
      http: {
        method,
        path: rawPath,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest",
      },
      requestId: "req-1",
      routeKey: `${method} ${rawPath}`,
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  };
}

describe("End-to-end Phase 1 API handlers", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "festivesafe-handlers-"));
    process.env.LOCAL_DATA_FILE = path.join(tempDir, "store.json");
    process.env.PERSISTENCE_MODE = "local";
    resetRepositoryForTests();
  });

  afterEach(() => {
    delete process.env.LOCAL_DATA_FILE;
    resetRepositoryForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("completes event -> zone -> QR -> attendee report -> coordinator queue & detail -> status lookup", async () => {
    const adminLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminLogin.body!) as { token: string }).token;
    const coordLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_local" })
    );
    const coordToken = (JSON.parse(coordLogin.body!) as { token: string }).token;

    // 1. Create event
    const createEvtRes = await eventsHandler(
      makeEvent("POST", "/events", {
        name: "Riverfront Cultural Night",
        description: "Evening festival",
        venue: "Riverfront Park",
        start_at: "2026-12-20T17:00:00.000Z",
        end_at: "2026-12-20T23:00:00.000Z",
        timezone: "Asia/Kolkata",
        status: "ACTIVE",
      }, undefined, adminToken)
    );
    expect(createEvtRes.statusCode).toBe(201);
    const { event } = JSON.parse(createEvtRes.body!) as {
      event: { event_id: string };
    };
    const { getRepository } = await import("../repositories/index.js");
    await getRepository().grantEventAccessToUser("user_coord_local", event.event_id);

    // 2. Create two zones
    const z1Res = await eventsHandler(
      makeEvent("POST", `/events/${event.event_id}/zones`, {
        name: "Gate A",
        description: "Main entry",
        zone_type: "STANDARD",
      }, undefined, adminToken)
    );
    expect(z1Res.statusCode).toBe(201);
    const { zone: zone1 } = JSON.parse(z1Res.body!) as {
      zone: { zone_id: string };
    };

    // 3. Generate QR code for zone 1
    const qrRes = await eventsHandler(
      makeEvent("POST", `/events/${event.event_id}/qr`, {
        zone_id: zone1.zone_id,
      }, undefined, adminToken)
    );
    expect(qrRes.statusCode).toBe(201);
    const { token } = JSON.parse(qrRes.body!) as { token: string };

    // 4. Validate QR token publicly
    const validateRes = await publicHandler(
      makeEvent("GET", `/public/qr/${encodeURIComponent(token)}`)
    );
    expect(validateRes.statusCode).toBe(200);
    const validated = JSON.parse(validateRes.body!) as {
      preselected_zone_id: string;
      zones: Array<{ zone_id: string }>;
    };
    expect(validated.preselected_zone_id).toBe(zone1.zone_id);
    expect(validated.zones).toHaveLength(1);

    // 5. Reject invalid report submission
    const invalidRes = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: token,
        zone_id: zone1.zone_id,
        category: "MEDICAL",
        description: "short",
        anonymous: true,
        consent_acknowledged: false,
      })
    );
    expect(invalidRes.statusCode).toBe(400);

    // 6. Submit valid report
    const reportText =
      "Visitor fainted near Gate A water kiosk; needs medical assistance immediately.";
    const submitRes = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: token,
        zone_id: zone1.zone_id,
        category: "MEDICAL",
        description: reportText,
        anonymous: true,
        consent_acknowledged: true,
        media_keys: [],
      })
    );
    expect(submitRes.statusCode).toBe(201);
    const confirmation = JSON.parse(submitRes.body!) as {
      reference_code: string;
      server_received_at: string;
      incident_id?: string;
    };
    expect(confirmation.reference_code).toMatch(/^FS-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(confirmation.incident_id).toBeUndefined(); // Never expose internal IDs

    // 7. Retrieve in coordinator queue & detail
    const queueRes = await incidentsHandler(
      makeEvent("GET", `/events/${event.event_id}/incidents`, undefined, undefined, coordToken)
    );
    expect(queueRes.statusCode).toBe(200);
    const queue = JSON.parse(queueRes.body!) as {
      incidents: Array<{ incident_id: string; reference_code: string }>;
    };
    expect(queue.incidents).toHaveLength(1);
    expect(queue.incidents[0]?.reference_code).toBe(confirmation.reference_code);

    const detailRes = await incidentsHandler(
      makeEvent("GET", `/incidents/${queue.incidents[0]!.incident_id}`, undefined, undefined, coordToken)
    );
    expect(detailRes.statusCode).toBe(200);
    const detail = JSON.parse(detailRes.body!) as {
      reports: Array<{ original_text: string }>;
    };
    expect(detail.reports[0]?.original_text).toBe(reportText);

    // 8. Public status lookup
    const statusRes = await publicHandler(
      makeEvent(
        "GET",
        `/public/status/${encodeURIComponent(confirmation.reference_code)}`
      )
    );
    expect(statusRes.statusCode).toBe(200);
    const statusBody = JSON.parse(statusRes.body!) as {
      public_status: string;
      reference_code: string;
    };
    expect(statusBody.public_status).toBe("Received");
    expect(statusBody.reference_code).toBe(confirmation.reference_code);
  });

  it("enforces lifecycle transitions, priority, notes, rejection reason, audit history, and concurrency", async () => {
    const adminLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminLogin.body!) as { token: string }).token;
    const coordLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_local" })
    );
    const coordToken = (JSON.parse(coordLogin.body!) as { token: string }).token;

    const evtRes = await eventsHandler(
      makeEvent("POST", "/events", {
        name: "Phase 2A Test Event",
        description: "Lifecycle verification",
        venue: "Main Arena",
        start_at: "2026-12-20T17:00:00.000Z",
        end_at: "2026-12-20T23:00:00.000Z",
        timezone: "Asia/Kolkata",
        status: "ACTIVE",
      }, undefined, adminToken)
    );
    const { event } = JSON.parse(evtRes.body!) as { event: { event_id: string } };
    const { getRepository } = await import("../repositories/index.js");
    await getRepository().grantEventAccessToUser("user_coord_local", event.event_id);

    const zoneRes = await eventsHandler(
      makeEvent("POST", `/events/${event.event_id}/zones`, {
        name: "North Gate",
        description: "Entry",
        zone_type: "STANDARD",
      }, undefined, adminToken)
    );
    const { zone } = JSON.parse(zoneRes.body!) as { zone: { zone_id: string } };

    const qrRes = await eventsHandler(
      makeEvent("POST", `/events/${event.event_id}/qr`, { zone_id: zone.zone_id }, undefined, adminToken)
    );
    const { token } = JSON.parse(qrRes.body!) as { token: string };

    const submitRes = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: token,
        zone_id: zone.zone_id,
        category: "CROWDING",
        description: "Large crowd forming near North Gate barricades.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );
    const { reference_code } = JSON.parse(submitRes.body!) as {
      reference_code: string;
    };

    const queueRes = await incidentsHandler(
      makeEvent("GET", `/events/${event.event_id}/incidents`, undefined, undefined, coordToken)
    );
    const queue = JSON.parse(queueRes.body!) as {
      incidents: Array<{ incident_id: string; version: number; status: string }>;
    };
    const incId = queue.incidents[0]!.incident_id;
    expect(queue.incidents[0]!.status).toBe("RECEIVED");

    // Invalid transition RECEIVED -> RESOLVED must fail (400)
    const badTransition = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "RESOLVED",
        expected_version: 1,
      }, undefined, coordToken)
    );
    expect(badTransition.statusCode).toBe(400);

    // Rejection without reason must fail (400)
    const badReject = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "REJECTED",
        expected_version: 1,
      }, undefined, coordToken)
    );
    expect(badReject.statusCode).toBe(400);

    // Valid transition RECEIVED -> UNDER_REVIEW
    const reviewRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "UNDER_REVIEW",
        expected_version: 1,
      }, undefined, coordToken)
    );
    expect(reviewRes.statusCode).toBe(200);
    const afterReview = JSON.parse(reviewRes.body!) as {
      incident: { version: number; status: string };
    };
    expect(afterReview.incident.version).toBe(2);

    // Stale expected_version (1) must return 409 VERSION_CONFLICT
    const staleRes = await incidentsHandler(
      makeEvent("PATCH", `/incidents/${incId}/priority`, {
        priority: "CRITICAL",
        expected_version: 1,
      }, undefined, coordToken)
    );
    expect(staleRes.statusCode).toBe(409);

    // Valid priority update with current version (2)
    const prioRes = await incidentsHandler(
      makeEvent("PATCH", `/incidents/${incId}/priority`, {
        priority: "CRITICAL",
        expected_version: 2,
      }, undefined, coordToken)
    );
    expect(prioRes.statusCode).toBe(200);

    // Add internal coordinator note (version 3)
    const secretNote = "Internal: Security team radio channel 4 notified.";
    const noteRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/notes`, {
        note: secretNote,
        expected_version: 3,
      }, undefined, coordToken)
    );
    expect(noteRes.statusCode).toBe(201);

    // Verify -> Assigned -> In Progress -> Resolved
    const verifyRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "VERIFIED",
        expected_version: 4,
      }, undefined, coordToken)
    );
    expect(verifyRes.statusCode).toBe(200);

    const assignRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "ASSIGNED",
        expected_version: 5,
      }, undefined, coordToken)
    );
    expect(assignRes.statusCode).toBe(200);

    const progRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "IN_PROGRESS",
        expected_version: 6,
      }, undefined, coordToken)
    );
    expect(progRes.statusCode).toBe(200);

    const resolvedRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "RESOLVED",
        expected_version: 7,
      }, undefined, coordToken)
    );
    expect(resolvedRes.statusCode).toBe(200);
    const resolvedBody = JSON.parse(resolvedRes.body!) as {
      history: Array<{ action: string; actor_id: string }>;
      notes: Array<{ text: string }>;
      reports: Array<{ original_text: string }>;
    };
    expect(resolvedBody.history.length).toBeGreaterThanOrEqual(7);
    expect(resolvedBody.history[1]?.actor_id).toBe("user_coord_local");
    expect(resolvedBody.notes[0]?.text).toBe(secretNote);
    expect(resolvedBody.reports[0]?.original_text).toBe(
      "Large crowd forming near North Gate barricades."
    );

    // Public status lookup must reflect "Resolved" and NEVER expose internal notes
    const publicRes = await publicHandler(
      makeEvent("GET", `/public/status/${encodeURIComponent(reference_code)}`)
    );
    expect(publicRes.statusCode).toBe(200);
    expect(publicRes.body).not.toContain(secretNote);
    const publicJson = JSON.parse(publicRes.body!) as { public_status: string };
    expect(publicJson.public_status).toBe("Resolved");

    // Re-open to UNDER_REVIEW and reject with a reason
    const reopenRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "UNDER_REVIEW",
        expected_version: 8,
      }, undefined, coordToken)
    );
    expect(reopenRes.statusCode).toBe(200);

    const rejectRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "REJECTED",
        expected_version: 9,
        reason: "Duplicate test report confirmed by gate lead.",
      }, undefined, coordToken)
    );
    expect(rejectRes.statusCode).toBe(200);
    const rejectBody = JSON.parse(rejectRes.body!) as {
      incident: { status: string; rejection_reason?: string };
    };
    expect(rejectBody.incident.status).toBe("REJECTED");
    expect(rejectBody.incident.rejection_reason).toBe(
      "Duplicate test report confirmed by gate lead."
    );
  });
});
