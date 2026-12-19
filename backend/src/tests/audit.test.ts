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
      requestId: "req-2c",
      routeKey: `${method} ${rawPath}`,
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  };
}

describe("Phase 2C Unified Audit History & Integrity", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "festivesafe-2c-"));
    process.env.LOCAL_DATA_FILE = path.join(tempDir, "store.json");
    process.env.PERSISTENCE_MODE = "local";
    resetRepositoryForTests();
  });

  afterEach(() => {
    delete process.env.LOCAL_DATA_FILE;
    resetRepositoryForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("records unified audit fields across all actions, preserves history, supports event-level filters, and rejects mutations", async () => {
    const adminLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminLogin.body!) as { token: string }).token;
    const coordLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_local" })
    );
    const coordToken = (JSON.parse(coordLogin.body!) as { token: string }).token;
    const respLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_resp_ananya" })
    );
    const respToken = (JSON.parse(respLogin.body!) as { token: string }).token;

    const eventId = "evt_winter_lights_2026";
    const zoneId = "zone_main_gate";

    const qrRes = await eventsHandler(
      makeEvent("POST", `/events/${eventId}/qr`, { zone_id: zoneId }, undefined, adminToken)
    );
    const { token } = JSON.parse(qrRes.body!) as { token: string };

    await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: token,
        zone_id: zoneId,
        category: "FACILITY",
        description: "Power cable exposed near Main Gate walkway.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );

    const queueRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, undefined, coordToken)
    );
    const incId = (
      JSON.parse(queueRes.body!) as {
        incidents: Array<{ incident_id: string }>;
      }
    ).incidents[0]!.incident_id;

    await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/status`, {
        status: "VERIFIED",
        expected_version: 1,
      }, undefined, coordToken)
    );
    await incidentsHandler(
      makeEvent("PATCH", `/incidents/${incId}/priority`, {
        priority: "CRITICAL",
        expected_version: 2,
      }, undefined, coordToken)
    );

    const assignRes = await incidentsHandler(
      makeEvent("POST", `/incidents/${incId}/assign`, {
        responder_id: "resp_ananya_med",
        expected_version: 3,
      }, undefined, coordToken)
    );
    const assignmentId = (
      JSON.parse(assignRes.body!) as {
        assignments: Array<{ assignment_id: string }>;
      }
    ).assignments[0]!.assignment_id;

    await respondersHandler(
      makeEvent("POST", `/assignments/${assignmentId}/acknowledge`, undefined, undefined, respToken)
    );

    // Concurrent stale update must fail and NOT write an audit record
    const staleRes = await incidentsHandler(
      makeEvent("PATCH", `/incidents/${incId}/priority`, {
        priority: "LOW",
        expected_version: 2,
      }, undefined, coordToken)
    );
    expect(staleRes.statusCode).toBe(409);

    // Event-level audit query
    const auditRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/audit`, undefined, undefined, coordToken)
    );
    expect(auditRes.statusCode).toBe(200);
    const { history } = JSON.parse(auditRes.body!) as {
      history: Array<{
        history_id: string;
        event_id: string;
        incident_id: string;
        assignment_id?: string;
        action: string;
        actor_id: string;
        actor_role: string;
        timestamp: string;
        previous_value?: string;
        new_value?: string;
      }>;
    };

    expect(history.length).toBe(5);
    const prioEntry = history.find((h) => h.action === "PRIORITY_UPDATED");
    expect(prioEntry?.previous_value).toBe("MEDIUM");
    expect(prioEntry?.new_value).toBe("CRITICAL");
    expect(prioEntry?.actor_role).toBe("COORDINATOR");

    const ackEntry = history.find((h) => h.action === "ASSIGNMENT_ACKNOWLEDGED");
    expect(ackEntry?.actor_role).toBe("RESPONDER");
    expect(ackEntry?.assignment_id).toBe(assignmentId);

    // Filter by actor_role=RESPONDER
    const filteredRes = await incidentsHandler(
      makeEvent(
        "GET",
        `/events/${eventId}/audit`,
        undefined,
        { actor_role: "RESPONDER" },
        coordToken
      )
    );
    expect(filteredRes.statusCode).toBe(200);
    const filtered = JSON.parse(filteredRes.body!) as { history: unknown[] };
    expect(filtered.history).toHaveLength(1);

    // Modification / deletion attempts must be rejected (405)
    const delAudit = await incidentsHandler(
      makeEvent("DELETE", `/events/${eventId}/audit`, undefined, undefined, adminToken)
    );
    expect(delAudit.statusCode).toBe(405);

    const patchHistory = await incidentsHandler(
      makeEvent("PATCH", `/incidents/${incId}/history`, { action: "TAMPERED" }, undefined, adminToken)
    );
    expect(patchHistory.statusCode).toBe(405);
  });
});
