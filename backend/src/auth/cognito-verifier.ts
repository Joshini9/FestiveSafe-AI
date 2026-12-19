import { createPublicKey, verify, type JsonWebKey } from "crypto";
import { AuthError, type AuthContext, type AuthenticatedRole } from "./types.js";

export interface JwkWithKid extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

export interface CognitoVerifierConfig {
  region: string;
  userPoolId: string;
  clientId?: string;
  jwksOverride?: JwkWithKid[];
}

interface JwksCacheEntry {
  keys: JwkWithKid[];
  fetchedAt: number;
}

const jwksCache = new Map<string, JwksCacheEntry>();
const JWKS_TTL_MS = 5 * 60 * 1000;

function decodeBase64UrlJson<T>(segment: string): T {
  const padded =
    segment.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (segment.length % 4)) % 4);
  const json = Buffer.from(padded, "base64").toString("utf8");
  return JSON.parse(json) as T;
}

function base64UrlToBuffer(segment: string): Buffer {
  const padded =
    segment.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (segment.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

function mapCognitoGroupsToRole(groups: unknown): AuthenticatedRole | null {
  if (!Array.isArray(groups)) return null;
  const normalized = groups.map((g) => String(g).trim());
  if (
    normalized.includes("Administrator") ||
    normalized.includes("EVENT_ADMIN")
  ) {
    return "EVENT_ADMIN";
  }
  if (
    normalized.includes("Coordinator") ||
    normalized.includes("COORDINATOR")
  ) {
    return "COORDINATOR";
  }
  if (normalized.includes("Responder") || normalized.includes("RESPONDER")) {
    return "RESPONDER";
  }
  return null;
}

async function fetchJwks(
  issuer: string,
  override?: JwkWithKid[]
): Promise<JwkWithKid[]> {
  if (override) return override;
  const cached = jwksCache.get(issuer);
  if (cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys;
  }

  const res = await fetch(`${issuer}/.well-known/jwks.json`);
  if (!res.ok) {
    throw new AuthError(
      401,
      "JWKS_FETCH_FAILED",
      "Unable to fetch Cognito signing keys"
    );
  }
  const data = (await res.json()) as { keys?: JwkWithKid[] };
  const keys = data.keys ?? [];
  jwksCache.set(issuer, { keys, fetchedAt: Date.now() });
  return keys;
}

export async function verifyCognitoJwt(
  token: string,
  config?: Partial<CognitoVerifierConfig>,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<AuthContext> {
  const region = config?.region || process.env.AWS_REGION || "ap-south-1";
  const userPoolId =
    config?.userPoolId || process.env.COGNITO_USER_POOL_ID || "";
  const clientId = config?.clientId || process.env.COGNITO_CLIENT_ID;

  if (!userPoolId) {
    throw new AuthError(
      500,
      "COGNITO_NOT_CONFIGURED",
      "Cognito User Pool ID is not configured on the backend"
    );
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new AuthError(401, "INVALID_TOKEN", "Malformed JWT");
  }

  const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string];
  let header: { kid?: string; alg?: string };
  let claims: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson<{ kid?: string; alg?: string }>(headerSeg);
    claims = decodeBase64UrlJson<Record<string, unknown>>(payloadSeg);
  } catch {
    throw new AuthError(401, "INVALID_TOKEN", "Invalid JWT encoding");
  }

  if (header.alg !== "RS256" || !header.kid) {
    throw new AuthError(401, "INVALID_TOKEN", "Unsupported JWT algorithm");
  }

  const expectedIssuer = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`;
  if (claims.iss !== expectedIssuer) {
    throw new AuthError(401, "INVALID_ISSUER", "Token issuer mismatch");
  }

  if (claims.token_use !== "access") {
    throw new AuthError(
      401,
      "INVALID_TOKEN_USE",
      "Token must be a Cognito access token"
    );
  }

  if (clientId && claims.client_id !== clientId) {
    throw new AuthError(401, "INVALID_CLIENT", "Token client_id mismatch");
  }

  if (typeof claims.exp !== "number" || claims.exp <= nowSeconds) {
    throw new AuthError(401, "TOKEN_EXPIRED", "Access token has expired");
  }

  if (typeof claims.nbf === "number" && claims.nbf > nowSeconds) {
    throw new AuthError(401, "TOKEN_NOT_ACTIVE", "Token is not yet active");
  }

  const jwks = await fetchJwks(expectedIssuer, config?.jwksOverride);
  const matchingKey = jwks.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    throw new AuthError(401, "UNKNOWN_KEY_ID", "Signing key not found in JWKS");
  }

  const publicKey = createPublicKey({ key: matchingKey, format: "jwk" });
  const signingInput = Buffer.from(`${headerSeg}.${payloadSeg}`, "utf8");
  const signature = base64UrlToBuffer(sigSeg);

  const validSignature = verify("RSA-SHA256", signingInput, publicKey, signature);
  if (!validSignature) {
    throw new AuthError(401, "INVALID_SIGNATURE", "Invalid JWT signature");
  }

  const role = mapCognitoGroupsToRole(claims["cognito:groups"]);
  if (!role) {
    throw new AuthError(
      403,
      "MISSING_ROLE_CLAIM",
      "Authenticated user has no authorized FestiveSafe role group"
    );
  }

  const userId = typeof claims.sub === "string" ? claims.sub : "";
  if (!userId) {
    throw new AuthError(401, "INVALID_TOKEN", "Missing sub claim");
  }

  const rawEventIds = claims["custom:event_ids"];
  const assignedEventIds =
    typeof rawEventIds === "string"
      ? rawEventIds
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const responderId =
    typeof claims["custom:responder_id"] === "string"
      ? claims["custom:responder_id"]
      : undefined;

  return {
    user_id: userId,
    email: typeof claims.email === "string" ? claims.email : undefined,
    display_name:
      typeof claims.username === "string"
        ? claims.username
        : typeof claims.email === "string"
          ? claims.email
          : userId,
    role,
    assigned_event_ids: assignedEventIds,
    ...(responderId ? { responder_id: responderId } : {}),
    auth_mode: "cognito",
  };
}
