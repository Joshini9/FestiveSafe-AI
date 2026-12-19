import { createHmac, timingSafeEqual } from "crypto";
import { AuthError, type AuthContext } from "./types.js";

const LOCAL_DEV_PREFIX = "fsdev";
const DEFAULT_LOCAL_AUTH_SECRET =
  "festivesafe-local-dev-auth-only-not-for-prod-32c";

interface LocalTokenPayload {
  iss: "festivesafe-local-dev";
  token_use: "local_dev_access";
  sub: string;
  exp: number;
}

export function isLocalAuthAllowed(): boolean {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.PERSISTENCE_MODE === "dynamodb" ||
    Boolean(process.env.AWS_EXECUTION_ENV)
  ) {
    return false;
  }
  return process.env.AUTH_MODE !== "cognito";
}

function getLocalAuthSecret(): string {
  return process.env.LOCAL_AUTH_SECRET || DEFAULT_LOCAL_AUTH_SECRET;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(input: string): Buffer {
  const padded =
    input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

function signSegment(encoded: string): string {
  return toBase64Url(
    createHmac("sha256", getLocalAuthSecret()).update(encoded).digest()
  );
}

export function issueLocalDevToken(
  userId: string,
  ttlSeconds = 8 * 3600
): { token: string; expires_at: string } {
  if (!isLocalAuthAllowed()) {
    throw new AuthError(
      403,
      "LOCAL_AUTH_DISABLED",
      "Local development authentication is disabled in production/Cognito mode"
    );
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload: LocalTokenPayload = {
    iss: "festivesafe-local-dev",
    token_use: "local_dev_access",
    sub: userId,
    exp,
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = signSegment(encoded);
  return {
    token: `${LOCAL_DEV_PREFIX}.${encoded}.${sig}`,
    expires_at: new Date(exp * 1000).toISOString(),
  };
}

export function verifyLocalDevTokenPayload(
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): LocalTokenPayload {
  if (!isLocalAuthAllowed()) {
    throw new AuthError(
      401,
      "LOCAL_AUTH_DISABLED",
      "Local development tokens are not accepted in production/Cognito mode"
    );
  }

  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== LOCAL_DEV_PREFIX) {
    throw new AuthError(401, "INVALID_TOKEN", "Invalid local development token");
  }

  const [, encoded, providedSig] = parts as [string, string, string];
  const expectedSig = signSegment(encoded);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AuthError(401, "INVALID_SIGNATURE", "Invalid token signature");
  }

  let parsed: Partial<LocalTokenPayload>;
  try {
    parsed = JSON.parse(fromBase64Url(encoded).toString("utf8")) as Partial<LocalTokenPayload>;
  } catch {
    throw new AuthError(401, "INVALID_TOKEN", "Malformed local token payload");
  }

  if (
    parsed.iss !== "festivesafe-local-dev" ||
    parsed.token_use !== "local_dev_access" ||
    typeof parsed.sub !== "string" ||
    !parsed.sub
  ) {
    throw new AuthError(401, "INVALID_TOKEN", "Invalid local token claims");
  }

  if (typeof parsed.exp !== "number" || parsed.exp <= nowSeconds) {
    throw new AuthError(401, "TOKEN_EXPIRED", "Local session has expired");
  }

  return parsed as LocalTokenPayload;
}

export function toLocalAuthContext(user: {
  user_id: string;
  email: string;
  display_name: string;
  role: AuthContext["role"];
  assigned_event_ids: string[];
  responder_id?: string;
}): AuthContext {
  return {
    user_id: user.user_id,
    email: user.email,
    display_name: user.display_name,
    role: user.role,
    assigned_event_ids: user.assigned_event_ids,
    ...(user.responder_id ? { responder_id: user.responder_id } : {}),
    auth_mode: "local_dev",
  };
}
