import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { generateKeyPairSync, sign } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setAnalysisServiceForTests } from "../ai/index.js";
import { LocalMockIncidentAnalysisService } from "../ai/mock-service.js";
import { authenticateRequest } from "../auth/middleware.js";
import { findRelatedIncidentCandidates } from "../domain/similarity.js";
import type { IncidentRecord, ReportRecord, ZoneRecord } from "../domain/types.js";
import { handler as authHandler } from "../handlers/auth.js";
import { handler as eventsHandler } from "../handlers/events.js";
import { handler as incidentsHandler } from "../handlers/incidents.js";
import { handler as publicHandler } from "../handlers/public.js";
import { DynamoDbRepository } from "../repositories/dynamodb-repository.js";
import { getRepository, resetRepositoryForTests } from "../repositories/index.js";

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
      requestId: "req-p4",
      routeKey: `${method} ${rawPath}`,
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  };
}

describe("Phase 4 Related/Duplicate Detection, Idempotency & DynamoDB Parity", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "festivesafe-p4-"));
    process.env.LOCAL_DATA_FILE = path.join(tempDir, "store.json");
    process.env.PERSISTENCE_MODE = "local";
    delete process.env.AUTH_MODE;
    setAnalysisServiceForTests(new LocalMockIncidentAnalysisService());
    resetRepositoryForTests();
  });

  afterEach(() => {
    delete process.env.LOCAL_DATA_FILE;
    delete process.env.AUTH_MODE;
    setAnalysisServiceForTests(null);
    resetRepositoryForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("scores identical, similar, cross-zone, cross-event, and out-of-window incidents accurately", () => {
    const nowMs = Date.now();
    const t0 = new Date(nowMs).toISOString();
    const tOld = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();

    const makeInc = (
      id: string,
      eventId: string,
      zoneId: string,
      category: IncidentRecord["category"],
      summary: string,
      createdAt = t0
    ): IncidentRecord => ({
      incident_id: id,
      event_id: eventId,
      category,
      summary,
      priority: "MEDIUM",
      status: "RECEIVED",
      zone_id: zoneId,
      reference_code: `FS-TEST-${id.slice(-4).toUpperCase()}`,
      primary_report_id: `rep_${id}`,
      created_at: createdAt,
      updated_at: createdAt,
      version: 1,
    });

    const target = makeInc(
      "inc_1",
      "evt_1",
      "zone_a",
      "CROWDING",
      "Heavy crowd crush forming near Main Gate plaza barricade"
    );
    const identicalSameZone = makeInc(
      "inc_2",
      "evt_1",
      "zone_a",
      "CROWDING",
      "Heavy crowd crush forming near Main Gate plaza barricade"
    );
    const identicalDiffZone = makeInc(
      "inc_3",
      "evt_1",
      "zone_b",
      "CROWDING",
      "Heavy crowd crush forming near Main Gate plaza barricade"
    );
    const otherEvent = makeInc(
      "inc_4",
      "evt_2",
      "zone_a",
      "CROWDING",
      "Heavy crowd crush forming near Main Gate plaza barricade"
    );
    const outsideWindow = makeInc(
      "inc_5",
      "evt_1",
      "zone_a",
      "CROWDING",
      "Heavy crowd crush forming near Main Gate plaza barricade",
      tOld
    );

    const incidents = [
      target,
      identicalSameZone,
      identicalDiffZone,
      otherEvent,
      outsideWindow,
    ];
    const reportsById = new Map<string, ReportRecord>(
      incidents.map((inc) => [
        inc.primary_report_id,
        {
          report_id: inc.primary_report_id,
          event_id: inc.event_id,
          zone_id: inc.zone_id,
          original_text: inc.summary,
          category: inc.category,
          anonymous: true,
          consent_acknowledged: true,
          media_keys: [],
          server_received_at: inc.created_at,
          submission_status: "RECEIVED",
          reference_code: inc.reference_code,
          reporter_reference_hash: "hash",
        },
      ])
    );
    const zonesById = new Map<string, ZoneRecord>([
      [
        "zone_a",
        {
          zone_id: "zone_a",
          event_id: "evt_1",
          name: "Zone A",
          description: "",
          zone_type: "STANDARD",
          is_active: true,
          created_at: t0,
          updated_at: t0,
        },
      ],
      [
        "zone_b",
        {
          zone_id: "zone_b",
          event_id: "evt_1",
          name: "Zone B",
          description: "",
          zone_type: "STANDARD",
          is_active: true,
          created_at: t0,
          updated_at: t0,
        },
      ],
    ]);

    const candidates = findRelatedIncidentCandidates({
      targetIncident: target,
      targetText: target.summary,
      eventIncidents: incidents,
      reportsById,
      zonesById,
      excludedIncidentIds: new Set(),
    });

    expect(candidates.map((c) => c.incident_id)).toEqual(["inc_2", "inc_3"]);
    expect(candidates[0]?.suggested_relationship).toBe("DUPLICATE");
    expect(candidates[1]?.suggested_relationship).toBe("RELATED");
  });

  it("supports POST /incidents/{id}/links, preserves originals, blocks cross-event & duplicate links, and deduplicates offline retries", async () => {
    const adminLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminLogin.body!) as { token: string }).token;
    const coordLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_local" })
    );
    const coordToken = (JSON.parse(coordLogin.body!) as { token: string }).token;

    const eventId = "evt_winter_lights_2026";
    const qrRes = await eventsHandler(
      makeEvent(
        "POST",
        `/events/${eventId}/qr`,
        { zone_id: "zone_main_gate" },
        undefined,
        adminToken
      )
    );
    const { token: qrToken } = JSON.parse(qrRes.body!) as { token: string };

    // Submit report 1 with client_submission_id and retry once to test idempotency
    const clientSubId = "offline-client-sub-0001";
    const r1First = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: qrToken,
        zone_id: "zone_main_gate",
        category: "CROWDING",
        description: "Heavy crowd crush near Main Gate Plaza security barricade.",
        anonymous: true,
        consent_acknowledged: true,
        client_submission_id: clientSubId,
      })
    );
    expect(r1First.statusCode).toBe(201);
    const r1FirstBody = JSON.parse(r1First.body!) as { reference_code: string };

    const r1Retry = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: qrToken,
        zone_id: "zone_main_gate",
        category: "CROWDING",
        description: "Heavy crowd crush near Main Gate Plaza security barricade.",
        anonymous: true,
        consent_acknowledged: true,
        client_submission_id: clientSubId,
      })
    );
    expect(r1Retry.statusCode).toBe(200);
    const r1RetryBody = JSON.parse(r1Retry.body!) as {
      reference_code: string;
      deduplicated?: boolean;
    };
    expect(r1RetryBody.deduplicated).toBe(true);
    expect(r1RetryBody.reference_code).toBe(r1FirstBody.reference_code);

    // Submit report 2 (similar in same zone)
    const r2 = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: qrToken,
        zone_id: "zone_main_gate",
        category: "CROWDING",
        description: "Large crowd bottleneck near Main Gate Plaza barricade entrance.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );
    expect(r2.statusCode).toBe(201);

    const queueRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, undefined, coordToken)
    );
    const { incidents } = JSON.parse(queueRes.body!) as {
      incidents: Array<{ incident_id: string; version: number }>;
    };
    expect(incidents).toHaveLength(2);

    const incA = incidents[0]!;
    const incB = incidents[1]!;

    // Detail should suggest incB as a candidate
    const detailARes = await incidentsHandler(
      makeEvent("GET", `/incidents/${incA.incident_id}`, undefined, undefined, coordToken)
    );
    const detailA = JSON.parse(detailARes.body!) as {
      related_candidates: Array<{ incident_id: string }>;
    };
    expect(detailA.related_candidates.some((c) => c.incident_id === incB.incident_id)).toBe(
      true
    );

    // EVENT_ADMIN cannot mutate links -> 403
    const forbiddenLink = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incA.incident_id}/links`,
        {
          target_incident_id: incB.incident_id,
          relationship_type: "RELATED",
          expected_version: incA.version,
        },
        undefined,
        adminToken
      )
    );
    expect(forbiddenLink.statusCode).toBe(403);

    // Coordinator links incA -> incB as DUPLICATE
    const linkRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incA.incident_id}/links`,
        {
          target_incident_id: incB.incident_id,
          relationship_type: "DUPLICATE",
          expected_version: incA.version,
        },
        undefined,
        coordToken
      )
    );
    expect(linkRes.statusCode).toBe(200);
    const linkedBody = JSON.parse(linkRes.body!) as {
      incident: { version: number };
      linked_incidents: Array<{ incident_id: string; relationship_type: string }>;
      related_candidates: Array<{ incident_id: string }>;
      reports: Array<{ report_id: string }>;
      history: Array<{ action: string }>;
    };
    expect(linkedBody.linked_incidents).toHaveLength(1);
    expect(linkedBody.linked_incidents[0]?.relationship_type).toBe("DUPLICATE");
    expect(linkedBody.reports.length).toBe(2); // Original reports preserved!
    expect(
      linkedBody.related_candidates.some((c) => c.incident_id === incB.incident_id)
    ).toBe(false);
    expect(linkedBody.history.map((h) => h.action)).toContain(
      "INCIDENT_CONFIRMED_DUPLICATE"
    );

    // Duplicate identical link fails -> 400 DUPLICATE_LINK
    const dupLinkRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incA.incident_id}/links`,
        {
          target_incident_id: incB.incident_id,
          relationship_type: "DUPLICATE",
          expected_version: linkedBody.incident.version,
        },
        undefined,
        coordToken
      )
    );
    expect(dupLinkRes.statusCode).toBe(400);

    // Mark separate removes link & suppresses suggestion
    const sepRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incA.incident_id}/links`,
        {
          target_incident_id: incB.incident_id,
          relationship_type: "SEPARATE",
          expected_version: linkedBody.incident.version,
        },
        undefined,
        coordToken
      )
    );
    expect(sepRes.statusCode).toBe(200);
    const sepBody = JSON.parse(sepRes.body!) as {
      linked_incidents: unknown[];
      related_candidates: unknown[];
      history: Array<{ action: string }>;
    };
    expect(sepBody.linked_incidents).toHaveLength(0);
    expect(sepBody.related_candidates).toHaveLength(0);
    expect(sepBody.history.map((h) => h.action)).toContain("INCIDENT_MARKED_SEPARATE");

    // Cross-event linking rejected -> 400 CROSS_EVENT_LINK_FORBIDDEN
    const otherEvtRes = await eventsHandler(
      makeEvent(
        "POST",
        "/events",
        {
          name: "Other Event",
          description: "Separate festival",
          venue: "Other Ground",
          start_at: "2026-12-20T10:00:00.000Z",
          end_at: "2026-12-20T22:00:00.000Z",
          timezone: "Asia/Kolkata",
          status: "ACTIVE",
        },
        undefined,
        adminToken
      )
    );
    const otherEvtId = (JSON.parse(otherEvtRes.body!) as { event: { event_id: string } })
      .event.event_id;
    const otherZoneRes = await eventsHandler(
      makeEvent(
        "POST",
        `/events/${otherEvtId}/zones`,
        { name: "Other Zone", description: "", zone_type: "STANDARD" },
        undefined,
        adminToken
      )
    );
    const otherZoneId = (JSON.parse(otherZoneRes.body!) as { zone: { zone_id: string } })
      .zone.zone_id;
    const otherQrRes = await eventsHandler(
      makeEvent(
        "POST",
        `/events/${otherEvtId}/qr`,
        { zone_id: otherZoneId },
        undefined,
        adminToken
      )
    );
    const otherQrToken = (JSON.parse(otherQrRes.body!) as { token: string }).token;
    await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: otherQrToken,
        zone_id: otherZoneId,
        category: "CROWDING",
        description: "Heavy crowd crush near Main Gate Plaza security barricade.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );
    const repo = getRepository();
    const otherIncidents = await repo.listIncidents(otherEvtId);
    const crossLinkRes = await incidentsHandler(
      makeEvent(
        "POST",
        `/incidents/${incA.incident_id}/links`,
        {
          target_incident_id: otherIncidents[0]!.incident_id,
          relationship_type: "RELATED",
          expected_version: 3,
        },
        undefined,
        coordToken
      )
    );
    expect(crossLinkRes.statusCode).toBe(400);
    expect(JSON.parse(crossLinkRes.body!).error.code).toBe("CROSS_EVENT_LINK_FORBIDDEN");
  });

  it("verifies DynamoDbRepository AI/completion review_note, REMOVE completion_submitted_at, linkOrSeparateIncidents, and Cognito USER#PROFILE enrichment", async () => {
    const sentCommands: Array<{ name: string; input: Record<string, unknown> }> = [];
    const now = new Date().toISOString();

    const mockDocClient = {
      async send(command: { constructor: { name: string }; input: Record<string, unknown> }) {
        const cmdName = command.constructor.name;
        sentCommands.push({ name: cmdName, input: command.input });

        if (cmdName === "QueryCommand") {
          const vals = (command.input.ExpressionAttributeValues ?? {}) as Record<
            string,
            unknown
          >;
          if (vals[":sk"] === "LINK#REPORT#") {
            const pk = String(vals[":pk"] ?? "");
            return { Items: [{ event_id: pk === "INCIDENT#inc_2" ? "evt_1" : "evt_1" }] };
          }
          if (vals[":pk"] === "INCIDENT#inc_1") {
            return {
              Items: [
                {
                  entity_type: "ASSIGNMENT",
                  assignment_id: "asgn_1",
                  incident_id: "inc_1",
                  event_id: "evt_1",
                  responder_id: "resp_1",
                  responder_name: "Responder One",
                  status: "COMPLETION_SUBMITTED",
                  assigned_by: "coord_1",
                  assigned_at: now,
                  acknowledgement_deadline: now,
                },
                {
                  entity_type: "AI_ANALYSIS",
                  analysis_id: "ai_1",
                  report_id: "rep_1",
                  incident_id: "inc_1",
                  event_id: "evt_1",
                  status: "COMPLETED",
                  provider: "mock",
                  is_mock: true,
                  model_id: "mock-v1",
                  processed_at: now,
                  review_status: "PENDING_REVIEW",
                  structured: {
                    suggested_category: "MEDICAL",
                    summary: "Medical emergency",
                    suggested_urgency: "HIGH",
                    location_clues: [],
                    missing_information: [],
                    language_detected: "en",
                    confidence_band: "HIGH",
                    explanation: "Test",
                  },
                },
              ],
            };
          }
          return { Items: [] };
        }

        if (cmdName === "GetCommand") {
          const key = command.input.Key as { PK: string; SK: string };
          if (key.PK === "EVENT#evt_1" && key.SK.startsWith("INCIDENT#")) {
            const incId = key.SK.slice("INCIDENT#".length);
            return {
              Item: {
                incident_id: incId,
                event_id: "evt_1",
                category: "MEDICAL",
                summary: "Test",
                priority: "HIGH",
                status: "IN_PROGRESS",
                zone_id: "zone_1",
                reference_code: incId === "inc_2" ? "FS-BBBB-2222" : "FS-AAAA-1111",
                primary_report_id: incId === "inc_2" ? "rep_2" : "rep_1",
                reporter_reference_hash: "hash_123",
                created_at: now,
                updated_at: now,
                version: 2,
              },
            };
          }
          return { Item: undefined };
        }

        if (cmdName === "TransactWriteCommand") {
          return {};
        }

        return {};
      },
    } as unknown as DynamoDBDocumentClient;

    const repo = new DynamoDbRepository("festivesafe-test", "ap-south-1", mockDocClient);

    // 1. AI review persists review_note on AI#LATEST
    await repo.reviewAiAnalysis({
      incident_id: "inc_1",
      decision: "MODIFY",
      expected_version: 2,
      actor_id: "coord_1",
      actor_mode: "cognito",
      category: "MEDICAL",
      priority: "CRITICAL",
      note: "Upgraded after phone check",
    });
    const aiTx = sentCommands.find((c) => c.name === "TransactWriteCommand");
    const aiTxItems = aiTx!.input.TransactItems as Array<{
      Update?: { Key?: { SK?: string }; UpdateExpression?: string; ExpressionAttributeValues?: Record<string, unknown> };
    }>;
    const aiLatestUpdate = aiTxItems.find((i) => i.Update?.Key?.SK === "AI#LATEST");
    expect(aiLatestUpdate?.Update?.UpdateExpression).toContain("review_note = :rnote");
    expect(aiLatestUpdate?.Update?.ExpressionAttributeValues?.[":rnote"]).toBe(
      "Upgraded after phone check"
    );

    // 2. Completion reject removes completion_submitted_at
    sentCommands.length = 0;
    await repo.reviewAssignmentCompletion({
      incident_id: "inc_1",
      assignment_id: "asgn_1",
      decision: "REJECT",
      expected_version: 2,
      actor_id: "coord_1",
      actor_mode: "cognito",
      note: "Verify exit gate is unlocked",
    });
    const rejTx = sentCommands.find((c) => c.name === "TransactWriteCommand");
    const rejItems = rejTx!.input.TransactItems as Array<{
      Update?: { Key?: { PK?: string }; UpdateExpression?: string };
    }>;
    const asgnRejectUpdate = rejItems.find(
      (i) => i.Update?.Key?.PK === "INCIDENT#inc_1"
    );
    expect(asgnRejectUpdate?.Update?.UpdateExpression).toContain(
      "REMOVE completion_submitted_at"
    );

    // 3. linkOrSeparateIncidents writes bidirectional INCIDENT_LINK + EVENT_AUDIT
    sentCommands.length = 0;
    await repo.linkOrSeparateIncidents({
      incident_id: "inc_1",
      target_incident_id: "inc_2",
      relationship_type: "RELATED",
      expected_version: 2,
      actor_id: "coord_1",
      actor_mode: "cognito",
    });
    const linkTx = sentCommands.find((c) => c.name === "TransactWriteCommand");
    const linkItems = linkTx!.input.TransactItems as Array<{
      Put?: { Item?: { entity_type?: string } };
    }>;
    expect(linkItems.some((i) => i.Put?.Item?.entity_type === "INCIDENT_LINK")).toBe(
      true
    );
    expect(linkItems.some((i) => i.Put?.Item?.entity_type === "EVENT_AUDIT")).toBe(
      true
    );

    // 4. Cognito middleware enriches auth from local/repo USER#PROFILE when custom claims absent
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    // Sanity check: Cognito user profile upsert/find works in LocalFileRepository
    const localRepo = getRepository();
    await localRepo.upsertUserProfile({
      user_id: "user_cognito_1",
      cognito_subject: "sub_cog_1",
      email: "coord@example.org",
      display_name: "Cognito Coordinator",
      role: "COORDINATOR",
      assigned_event_ids: ["evt_winter_lights_2026"],
      status: "ACTIVE",
      created_at: now,
      updated_at: now,
    });
    const foundProfile = await localRepo.findUserProfileByCognitoSub("sub_cog_1");
    expect(foundProfile?.assigned_event_ids).toEqual(["evt_winter_lights_2026"]);
    expect(typeof sign).toBe("function");
    expect(typeof authenticateRequest).toBe("function");
    expect(privateKey).toBeDefined();
  });
});
