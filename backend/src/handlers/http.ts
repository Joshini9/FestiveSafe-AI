import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import type { z } from "zod";
import { MAX_JSON_BODY_BYTES } from "../domain/validation.js";

const CORS_HEADERS = {
  "content-type": "application/json",
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization,content-type",
  "access-control-allow-methods": "GET,POST,PATCH,OPTIONS",
};

export function jsonResponse(
  statusCode: number,
  body: unknown
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

export function errorResponse(
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(statusCode, {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  });
}

export function parseAndValidateBody<T>(
  event: APIGatewayProxyEventV2,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
):
  | { ok: true; data: T }
  | { ok: false; response: APIGatewayProxyStructuredResultV2 } {
  const rawBody = event.body ?? "";
  const decoded = event.isBase64Encoded
    ? Buffer.from(rawBody, "base64").toString("utf8")
    : rawBody;

  if (Buffer.byteLength(decoded, "utf8") > MAX_JSON_BODY_BYTES) {
    return {
      ok: false,
      response: errorResponse(
        413,
        "PAYLOAD_TOO_LARGE",
        `Request body exceeds ${MAX_JSON_BODY_BYTES} bytes limit`
      ),
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = decoded ? JSON.parse(decoded) : {};
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "INVALID_JSON", "Request body must be valid JSON"),
    };
  }

  const result = schema.safeParse(parsedJson);
  if (!result.success) {
    return {
      ok: false,
      response: errorResponse(
        400,
        "VALIDATION_ERROR",
        "Request validation failed",
        result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        }))
      ),
    };
  }

  return { ok: true, data: result.data };
}
