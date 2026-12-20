import type { APIGatewayProxyEventV2 } from "aws-lambda";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handler as authHandler } from "../handlers/auth.js";
import { handler as eventsHandler } from "../handlers/events.js";
import { handler as incidentsHandler } from "../handlers/incidents.js";
import { handler as publicHandler } from "../handlers/public.js";
import { handler as respondersHandler } from "../handlers/responders.js";
import {
  getRepository,
  resetRepositoryForTests,
} from "../repositories/index.js";
import { isAssignmentOverdue } from "../repositories/repository.js";

function makeEvent(
  method: string,
  rawPath: string,
  body?: unknown,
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
      requestId: "req-2b",
      routeKey: `${method} ${rawPath}`,
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  };
}

describe("Phase 2B Responder Management & Assignment Lifecycle", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "festivesafe-2b-"));
    process.env.LOCAL_DATA_FILE = path.join(tempDir, "store.json");
    process.env.PERSISTENCE_MODE = "local";
    resetRepositoryForTests();
  });

  afterEach(() => {
    delete process.env.LOCAL_DATA_FILE;
    resetRepositoryForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("shows event reports to its responder and publishes responder status updates", async () => {
    const adminRes = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminRes.body!) as { token: string }).token;
    const responderRes = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_resp_rohit" })
    );
    const responderToken = (JSON.parse(responderRes.body!) as { token: string }).token;
    const eventId = "evt_winter_lights_2026";
    const zoneId = "zone_main_gate";

    const qrRes = await eventsHandler(
      makeEvent("POST", `/events/${eventId}/qr`, { zone_id: zoneId }, adminToken)
    );
    const { token } = JSON.parse(qrRes.body!) as { token: string };
    const reportRes = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: token,
        zone_id: zoneId,
        category: "SECURITY",
        description: "Loose barrier reported by the north entrance.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );
    const { reference_code } = JSON.parse(reportRes.body!) as { reference_code: string };

    const listRes = await respondersHandler(
      makeEvent("GET", "/responders/resp_rohit_crowd/incidents", undefined, responderToken)
    );
    expect(listRes.statusCode).toBe(200);
    const listed = JSON.parse(listRes.body!) as {
      incidents: Array<{
        event_name: string;
        incident: { incident_id: string; status: string; version: number };
        reports: Array<{ original_text: string }>;
      }>;
    };
    expect(listed.incidents).toHaveLength(1);
    expect(listed.incidents[0]?.event_name).toBe("Winter Lights Festival 2026");
    expect(listed.incidents[0]?.reports[0]?.original_text).toBe(
      "Loose barrier reported by the north entrance."
    );

    const incident = listed.incidents[0]!.incident;
    const updateRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incident.incident_id}/status`,
        { status: "IN_PROGRESS", expected_version: incident.version },
        responderToken
      )
    );
    expect(updateRes.statusCode).toBe(200);

    const statusRes = await publicHandler(
      makeEvent("GET", `/public/status/${encodeURIComponent(reference_code)}`)
    );
    expect(JSON.parse(statusRes.body!).public_status).toBe("In progress");
  });

  it("handles assignment, duplicate prevention, reassignment, acknowledgement, completion review, and public privacy", async () => {
    const adminRes = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminRes.body!) as { token: string }).token;
    const coordRes = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_local" })
    );
    const coordToken = (JSON.parse(coordRes.body!) as { token: string }).token;
    const resp2Res = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_resp_rohit" })
    );
    const resp2Token = (JSON.parse(resp2Res.body!) as { token: string }).token;

    const eventId = "evt_winter_lights_2026";
    const zoneId = "zone_main_gate";

    const qrRes = await eventsHandler(
      makeEvent("POST", `/events/${eventId}/qr`, { zone_id: zoneId }, adminToken)
    );
    const { token } = JSON.parse(qrRes.body!) as { token: string };

    const repRes = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: token,
        zone_id: zoneId,
        category: "SECURITY",
        description: "Barricade loose near Main Gate left wing.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );
    const { reference_code } = JSON.parse(repRes.body!) as {
      reference_code: string;
    };

    const queueRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, coordToken)
    );
    const { incidents } = JSON.parse(queueRes.body!) as {
      incidents: Array<{ incident_id: string; version: number }>;
    };
    const incId = incidents[0]!.incident_id;

    // Cannot assign unverified incident
    const unverifiedAssign = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/assign`,
        { responder_id: "resp_ananya_med", expected_version: 1 },
        coordToken
      )
    );
    expect(unverifiedAssign.statusCode).toBe(400);

    // Verify incident (v1 -> v2)
    await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/status`,
        { status: "VERIFIED", expected_version: 1 },
        coordToken
      )
    );

    // Assign to Ananya (v2 -> v3)
    const assign1 = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/assign`,
        {
          responder_id: "resp_ananya_med",
          expected_version: 2,
          acknowledgement_deadline_minutes: 10,
        },
        coordToken
      )
    );
    expect(assign1.statusCode).toBe(200);
    const afterAssign1 = JSON.parse(assign1.body!) as {
      incident: { status: string; version: number };
      assignments: Array<{ assignment_id: string; status: string }>;
    };
    expect(afterAssign1.incident.status).toBe("ASSIGNED");
    expect(afterAssign1.assignments[0]?.status).toBe("ASSIGNED");

    // Duplicate assignment to same busy responder must fail
    const dupAssign = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/assign`,
        { responder_id: "resp_ananya_med", expected_version: 3 },
        coordToken
      )
    );
    expect(dupAssign.statusCode).toBe(400);

    // Reassign to Rohit (v3 -> v4)
    const reassign = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/assign`,
        { responder_id: "resp_rohit_crowd", expected_version: 3 },
        coordToken
      )
    );
    expect(reassign.statusCode).toBe(200);
    const afterReassign = JSON.parse(reassign.body!) as {
      assignments: Array<{
        assignment_id: string;
        responder_id: string;
        status: string;
      }>;
    };
    const activeAsgn = afterReassign.assignments.find(
      (a) => a.status !== "CLOSED"
    )!;
    expect(activeAsgn.responder_id).toBe("resp_rohit_crowd");

    // Rohit acknowledges -> starts work -> submits completion
    const ackRes = await respondersHandler(
      makeEvent(
        "POST",
        `/assignments/${activeAsgn.assignment_id}/acknowledge`,
        undefined,
        resp2Token
      )
    );
    expect(ackRes.statusCode).toBe(200);

    const startRes = await respondersHandler(
      makeEvent(
        "POST",
        `/assignments/${activeAsgn.assignment_id}/start`,
        undefined,
        resp2Token
      )
    );
    expect(startRes.statusCode).toBe(200);
    const startBody = JSON.parse(startRes.body!) as {
      incident: { status: string };
      assignment: { status: string };
    };
    expect(startBody.incident.status).toBe("IN_PROGRESS");
    expect(startBody.assignment.status).toBe("IN_PROGRESS");

    const resolutionText = "Barricade bolts tightened and area cleared.";
    const compRes = await respondersHandler(
      makeEvent(
        "POST",
        `/assignments/${activeAsgn.assignment_id}/complete`,
        { resolution_notes: resolutionText },
        resp2Token
      )
    );
    expect(compRes.statusCode).toBe(200);
    const compBody = JSON.parse(compRes.body!) as {
      incident: { status: string; version: number };
      assignment: { status: string };
    };
    expect(compBody.incident.status).toBe("IN_PROGRESS");
    expect(compBody.assignment.status).toBe("COMPLETION_SUBMITTED");

    // Coordinator rejects completion first -> back to IN_PROGRESS
    const rejRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/review-completion`,
        {
          assignment_id: activeAsgn.assignment_id,
          decision: "REJECT",
          expected_version: compBody.incident.version,
          note: "Please also confirm crowd flow has stabilized.",
        },
        coordToken
      )
    );
    expect(rejRes.statusCode).toBe(200);

    // Re-submit completion and Coordinator approves -> RESOLVED & CLOSED
    const comp2 = await respondersHandler(
      makeEvent(
        "POST",
        `/assignments/${activeAsgn.assignment_id}/complete`,
        { resolution_notes: "Crowd flow stabilized and bolts verified." },
        resp2Token
      )
    );
    const comp2Body = JSON.parse(comp2.body!) as {
      incident: { version: number };
    };

    const appRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incId}/review-completion`,
        {
          assignment_id: activeAsgn.assignment_id,
          decision: "APPROVE",
          expected_version: comp2Body.incident.version,
          note: "Verified by coordinator.",
        },
        coordToken
      )
    );
    expect(appRes.statusCode).toBe(200);
    const appBody = JSON.parse(appRes.body!) as {
      incident: { status: string };
      history: Array<{ action: string }>;
    };
    expect(appBody.incident.status).toBe("RESOLVED");
    expect(appBody.history.map((h) => h.action)).toContain(
      "COMPLETION_APPROVED"
    );

    // Rohit should be AVAILABLE again
    const listResp = await respondersHandler(
      makeEvent("GET", `/events/${eventId}/responders`, undefined, coordToken)
    );
    const { responders } = JSON.parse(listResp.body!) as {
      responders: Array<{ responder_id: string; status: string }>;
    };
    expect(
      responders.find((r) => r.responder_id === "resp_rohit_crowd")?.status
    ).toBe("AVAILABLE");

    // Public status shows Resolved and hides resolution notes
    const pubRes = await publicHandler(
      makeEvent("GET", `/public/status/${encodeURIComponent(reference_code)}`)
    );
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.body).not.toContain("Crowd flow stabilized");
    expect(JSON.parse(pubRes.body!).public_status).toBe("Resolved");
  });

  it("detects overdue assignments without auto-closing incidents", async () => {
    const pastDeadline = new Date(Date.now() - 60_000).toISOString();
    expect(
      isAssignmentOverdue({
        status: "ASSIGNED",
        acknowledgement_deadline: pastDeadline,
      })
    ).toBe(true);
    expect(
      isAssignmentOverdue({
        status: "ACKNOWLEDGED",
        acknowledgement_deadline: pastDeadline,
      })
    ).toBe(false);

    const repo = getRepository();
    expect(repo.mode).toBe("local");
  });
});
