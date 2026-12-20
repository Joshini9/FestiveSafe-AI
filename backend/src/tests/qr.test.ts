import { describe, expect, it } from "vitest";
import { createQrToken, verifyQrToken } from "../domain/qr.js";

describe("QR Token signing & verification", () => {
  it("creates and verifies an event + zone QR token", () => {
    const token = createQrToken("evt_123", "zone_abc");
    const payload = verifyQrToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.event_id).toBe("evt_123");
    expect(payload?.zone_id).toBe("zone_abc");
  });

  it("rejects tampered tokens", () => {
    const token = createQrToken("evt_123", "zone_abc");
    const [body, sig] = token.split(".");
    const tampered = `${body}x.${sig}`;
    expect(verifyQrToken(tampered)).toBeNull();
  });

  it("rejects malformed or empty tokens", () => {
    expect(verifyQrToken("")).toBeNull();
    expect(verifyQrToken("not-a-token")).toBeNull();
  });

  it("rejects expired QR tokens", () => {
    const token = createQrToken("evt_123", "zone_abc", 60);
    const nowSec = Math.floor(Date.now() / 1000);
    expect(verifyQrToken(token, nowSec + 10)).not.toBeNull();
    expect(verifyQrToken(token, nowSec + 120)).toBeNull();
  });
});
