import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { generateKeyPairSync, sign } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verifyCognitoJwt, type JwkWithKid } from "../auth/cognito-verifier.js";
import { isLocalAuthAllowed, issueLocalDevToken } from "../auth/local-dev-auth.js";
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
      requestId: "req-2d",
      routeKey: `${method} ${rawPath}`,
      stage: "$default",
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    isBase64Encoded: false,
  };
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

describe("Phase 2D Authentication & RBAC", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "festivesafe-2d-"));
    process.env.LOCAL_DATA_FILE = path.join(tempDir, "store.json");
    process.env.PERSISTENCE_MODE = "local";
    delete process.env.AUTH_MODE;
    resetRepositoryForTests();
  });

  afterEach(() => {
    delete process.env.LOCAL_DATA_FILE;
    delete process.env.AUTH_MODE;
    resetRepositoryForTests();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("verifies Cognito RS256 access tokens against JWKS and rejects invalid/expired/wrong-use tokens", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const jwk = publicKey.export({ format: "jwk" }) as JwkWithKid;
    jwk.kid = "test-kid-1";
    jwk.alg = "RS256";
    jwk.use = "sig";

    const region = "ap-south-1";
    const userPoolId = "ap-south-1_TestPool123";
    const now = Math.floor(Date.now() / 1000);

    function signJwt(claims: Record<string, unknown>, kid = "test-kid-1"): string {
      const header = toBase64Url(JSON.stringify({ alg: "RS256", kid }));
      const payload = toBase64Url(JSON.stringify(claims));
      const sig = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), privateKey);
      return `${header}.${payload}.${toBase64Url(sig)}`;
    }

    const validJwt = signJwt({
      sub: "cognito-sub-1",
      iss: `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`,
      token_use: "access",
      client_id: "client-123",
      exp: now + 300,
      "cognito:groups": ["Coordinator"],
      "custom:event_ids": "evt_winter_lights_2026",
    });

    const ctx = await verifyCognitoJwt(validJwt, {
      region,
      userPoolId,
      clientId: "client-123",
      jwksOverride: [jwk],
    });
    expect(ctx.user_id).toBe("cognito-sub-1");
    expect(ctx.role).toBe("COORDINATOR");
    expect(ctx.assigned_event_ids).toEqual(["evt_winter_lights_2026"]);
    expect(ctx.auth_mode).toBe("cognito");

    // Expired token rejected
    const expiredJwt = signJwt({
      sub: "cognito-sub-1",
      iss: `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`,
      token_use: "access",
      exp: now - 10,
      "cognito:groups": ["Coordinator"],
    });
    await expect(
      verifyCognitoJwt(expiredJwt, { region, userPoolId, jwksOverride: [jwk] })
    ).rejects.toThrow("Access token has expired");

    // Wrong token_use ("id" instead of "access") rejected
    const idJwt = signJwt({
      sub: "cognito-sub-1",
      iss: `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`,
      token_use: "id",
      exp: now + 300,
      "cognito:groups": ["Coordinator"],
    });
    await expect(
      verifyCognitoJwt(idJwt, { region, userPoolId, jwksOverride: [jwk] })
    ).rejects.toThrow("Token must be a Cognito access token");

    // Tampered signature rejected
    const tampered = validJwt.slice(0, -4) + "AAAA";
    await expect(
      verifyCognitoJwt(tampered, { region, userPoolId, jwksOverride: [jwk] })
    ).rejects.toThrow("Invalid JWT signature");
  });

  it("enforces RBAC, event membership, responder isolation, token expiration, and production fail-safe", async () => {
    const eventId = "evt_winter_lights_2026";

    // Missing token -> 401
    const noAuthRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`)
    );
    expect(noAuthRes.statusCode).toBe(401);

    // Invalid token -> 401
    const badTokenRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, "fsdev.bad.sig")
    );
    expect(badTokenRes.statusCode).toBe(401);

    // Expired local token -> 401
    const expiredLocal = issueLocalDevToken("user_coord_local", -60);
    const expiredRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, expiredLocal.token)
    );
    expect(expiredRes.statusCode).toBe(401);

    // Login users
    const coordLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_local" })
    );
    const coordToken = (JSON.parse(coordLogin.body!) as { token: string }).token;

    const respAnanyaLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_resp_ananya" })
    );
    const respAnanyaToken = (JSON.parse(respAnanyaLogin.body!) as { token: string }).token;

    const otherCoordLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_coord_other" })
    );
    const otherCoordToken = (JSON.parse(otherCoordLogin.body!) as { token: string }).token;

    // Coordinator accessing assigned event -> 200
    const coordQueue = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, coordToken)
    );
    expect(coordQueue.statusCode).toBe(200);

    // Other-event coordinator accessing unassigned event -> 403 EVENT_ACCESS_DENIED
    const crossEventRes = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, otherCoordToken)
    );
    expect(crossEventRes.statusCode).toBe(403);

    // Responder attempting coordinator actions -> 403 FORBIDDEN_ROLE
    const respToQueue = await incidentsHandler(
      makeEvent("GET", `/events/${eventId}/incidents`, undefined, respAnanyaToken)
    );
    expect(respToQueue.statusCode).toBe(403);

    const respToCreateEvent = await eventsHandler(
      makeEvent(
        "POST",
        "/events",
        {
          name: "Unauthorized Event",
          description: "Should fail",
          venue: "Nowhere",
          start_at: "2026-12-20T10:00:00.000Z",
          end_at: "2026-12-20T12:00:00.000Z",
        },
        respAnanyaToken
      )
    );
    expect(respToCreateEvent.statusCode).toBe(403);

    // Responder accessing another responder's assignments -> 403
    const otherRespAssignments = await respondersHandler(
      makeEvent("GET", "/responders/resp_rohit_crowd/assignments", undefined, respAnanyaToken)
    );
    expect(otherRespAssignments.statusCode).toBe(403);

    // Responder accessing own assignments -> 200
    const ownAssignments = await respondersHandler(
      makeEvent("GET", "/responders/resp_ananya_med/assignments", undefined, respAnanyaToken)
    );
    expect(ownAssignments.statusCode).toBe(200);

    // Anonymous public reporting still works without token
    const adminLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    const adminToken = (JSON.parse(adminLogin.body!) as { token: string }).token;
    const qrRes = await eventsHandler(
      makeEvent("POST", `/events/${eventId}/qr`, { zone_id: "zone_main_gate" }, adminToken)
    );
    const { token: qrToken } = JSON.parse(qrRes.body!) as { token: string };

    const pubReport = await publicHandler(
      makeEvent("POST", "/public/reports", {
        qr_token: qrToken,
        zone_id: "zone_main_gate",
        category: "OTHER",
        description: "Anonymous report still works without authentication.",
        anonymous: true,
        consent_acknowledged: true,
      })
    );
    expect(pubReport.statusCode).toBe(201);

    // Production fail-safe: local auth disabled when AUTH_MODE=cognito or PERSISTENCE_MODE=dynamodb
    process.env.AUTH_MODE = "cognito";
    expect(isLocalAuthAllowed()).toBe(false);
    const blockedLocalLogin = await authHandler(
      makeEvent("POST", "/auth/local/login", { user_id: "user_admin_local" })
    );
    expect(blockedLocalLogin.statusCode).toBe(403);
  });
});
