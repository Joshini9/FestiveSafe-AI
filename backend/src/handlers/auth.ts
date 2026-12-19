import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { z } from "zod";
import {
  isLocalAuthAllowed,
  issueLocalDevToken,
  toLocalAuthContext,
} from "../auth/local-dev-auth.js";
import { authenticateRequest } from "../auth/middleware.js";
import { AuthError } from "../auth/types.js";
import { getRepository } from "../repositories/index.js";
import {
  errorResponse,
  jsonResponse,
  parseAndValidateBody,
} from "./http.js";

const localLoginSchema = z.object({
  user_id: z.string().trim().min(1).max(64),
});

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const rawPath = event.rawPath;

  if (method === "OPTIONS") {
    return jsonResponse(204, {});
  }

  try {
    // GET /auth/me — Verify Bearer token (Cognito or Local Dev) and return user context
    if (method === "GET" && rawPath === "/auth/me") {
      const auth = await authenticateRequest(event);
      return jsonResponse(200, {
        authenticated: true,
        user: auth,
      });
    }

    // GET /auth/local/users — List synthetic local dev users (ONLY in local dev mode)
    if (method === "GET" && rawPath === "/auth/local/users") {
      if (!isLocalAuthAllowed()) {
        return errorResponse(
          403,
          "LOCAL_AUTH_DISABLED",
          "Local development authentication is disabled"
        );
      }
      const repo = getRepository();
      const users = await repo.listLocalUsers();
      return jsonResponse(200, {
        auth_mode: "local_dev",
        users: users.map((u) => ({
          user_id: u.user_id,
          email: u.email,
          display_name: u.display_name,
          role: u.role,
          assigned_event_ids: u.assigned_event_ids,
          ...(u.responder_id ? { responder_id: u.responder_id } : {}),
        })),
      });
    }

    // POST /auth/local/login — Issue signed local dev token (ONLY in local dev mode)
    if (method === "POST" && rawPath === "/auth/local/login") {
      if (!isLocalAuthAllowed()) {
        return errorResponse(
          403,
          "LOCAL_AUTH_DISABLED",
          "Local development authentication is disabled in production/Cognito mode"
        );
      }
      const parsed = parseAndValidateBody(event, localLoginSchema);
      if (!parsed.ok) return parsed.response;

      const repo = getRepository();
      const user = await repo.getLocalUserById(parsed.data.user_id);
      if (!user) {
        return errorResponse(
          401,
          "INVALID_CREDENTIALS",
          "Unknown local development user"
        );
      }

      const issued = issueLocalDevToken(user.user_id);
      return jsonResponse(200, {
        token: issued.token,
        expires_at: issued.expires_at,
        user: toLocalAuthContext(user),
      });
    }

    return errorResponse(404, "NOT_FOUND", "Endpoint not found");
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.statusCode, err.code, err.message);
    }
    console.error("Auth handler error:", err);
    return errorResponse(500, "INTERNAL_ERROR", "An unexpected error occurred");
  }
}
