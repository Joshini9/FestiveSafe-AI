import { createHmac, timingSafeEqual } from "crypto";

export interface QrPayload {
  v: 1;
  event_id: string;
  zone_id?: string;
  iat: number;
  exp?: number;
}

const DEFAULT_DEV_QR_SECRET = "festivesafe-local-dev-qr-signing-secret-32chars";
const DEFAULT_QR_TTL_SECONDS = 30 * 24 * 3600; // 30 days

function getQrSigningSecret(): string {
  return process.env.QR_SIGNING_SECRET || DEFAULT_DEV_QR_SECRET;
}

function getDefaultQrTtlSeconds(): number {
  const raw = Number(process.env.QR_TOKEN_TTL_SECONDS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_QR_TTL_SECONDS;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, "base64");
}

function signData(encodedPayload: string): string {
  const hmac = createHmac("sha256", getQrSigningSecret());
  hmac.update(encodedPayload);
  return toBase64Url(hmac.digest());
}

export function createQrToken(
  eventId: string,
  zoneId?: string,
  expiresInSeconds = getDefaultQrTtlSeconds()
): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const payload: QrPayload = {
    v: 1,
    event_id: eventId,
    ...(zoneId ? { zone_id: zoneId } : {}),
    iat: nowSeconds,
    exp: nowSeconds + expiresInSeconds,
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signature = signData(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifyQrToken(
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): QrPayload | null {
  if (!token || typeof token !== "string" || token.length > 512) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedSig = signData(encodedPayload);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload).toString("utf8")) as Partial<QrPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.event_id !== "string" ||
      parsed.event_id.length === 0 ||
      typeof parsed.iat !== "number"
    ) {
      return null;
    }
    if (parsed.zone_id !== undefined && typeof parsed.zone_id !== "string") {
      return null;
    }
    if (parsed.exp !== undefined) {
      if (typeof parsed.exp !== "number" || parsed.exp <= nowSeconds) {
        return null;
      }
    } else if (parsed.iat + getDefaultQrTtlSeconds() <= nowSeconds) {
      return null;
    }
    return {
      v: 1,
      event_id: parsed.event_id,
      ...(parsed.zone_id ? { zone_id: parsed.zone_id } : {}),
      iat: parsed.iat,
      ...(parsed.exp !== undefined ? { exp: parsed.exp } : {}),
    };
  } catch {
    return null;
  }
}
