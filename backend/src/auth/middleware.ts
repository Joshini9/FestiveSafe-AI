import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { getRepository } from "../repositories/index.js";
import { verifyCognitoJwt } from "./cognito-verifier.js";
import {
  isLocalAuthAllowed,
  toLocalAuthContext,
  verifyLocalDevTokenPayload,
} from "./local-dev-auth.js";
import { AuthError, type AuthContext, type AuthenticatedRole } from "./types.js";

function extractBearerToken(event: APIGatewayProxyEventV2): string {
  const header =
    event.headers?.authorization ?? event.headers?.Authorization ?? "";
  if (!header) {
    throw new AuthError(
      401,
      "MISSING_TOKEN",
      "Authorization Bearer token is required"
    );
  }
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    throw new AuthError(
      401,
      "INVALID_AUTH_HEADER",
      "Authorization header must use Bearer <token> format"
    );
  }
  return match[1].trim();
}

export async function authenticateRequest(
  event: APIGatewayProxyEventV2
): Promise<AuthContext> {
  const token = extractBearerToken(event);
  const authMode =
    process.env.AUTH_MODE === "cognito" || !isLocalAuthAllowed()
      ? "cognito"
      : "local_dev";

  if (authMode === "cognito") {
    return verifyCognitoJwt(token);
  }

  // Local development authentication only (explicitly separated from Cognito)
  const payload = verifyLocalDevTokenPayload(token);
  const repo = getRepository();
  const user = await repo.getLocalUserById(payload.sub);
  if (!user) {
    throw new AuthError(
      401,
      "USER_NOT_FOUND",
      "Authenticated local user no longer exists"
    );
  }
  return toLocalAuthContext(user);
}

export function requireRole(
  auth: AuthContext,
  allowedRoles: readonly AuthenticatedRole[]
): void {
  if (!allowedRoles.includes(auth.role)) {
    throw new AuthError(
      403,
      "FORBIDDEN_ROLE",
      `Role ${auth.role} is not authorized for this action`
    );
  }
}

export function requireEventAccess(auth: AuthContext, eventId: string): void {
  if (!auth.assigned_event_ids.includes(eventId)) {
    throw new AuthError(
      403,
      "EVENT_ACCESS_DENIED",
      "You are not assigned to this event"
    );
  }
}
