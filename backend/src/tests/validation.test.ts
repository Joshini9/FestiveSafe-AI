import { describe, expect, it } from "vitest";
import {
  createEventSchema,
  submitPublicReportSchema,
  uploadUrlRequestSchema,
} from "../domain/validation.js";

describe("Zod schema bounds and validation", () => {
  it("accepts a valid event creation payload", () => {
    const res = createEventSchema.safeParse({
      name: "Diwali Mela 2026",
      description: "Community festival event",
      venue: "Central Park",
      start_at: "2026-12-20T10:00:00.000Z",
      end_at: "2026-12-20T22:00:00.000Z",
      timezone: "Asia/Kolkata",
      status: "ACTIVE",
    });
    expect(res.success).toBe(true);
  });

  it("rejects short description or unacknowledged consent on public report", () => {
    const res = submitPublicReportSchema.safeParse({
      qr_token: "abcdefghij.1234567890",
      zone_id: "zone_1",
      category: "MEDICAL",
      description: "Too short",
      anonymous: true,
      consent_acknowledged: false,
      media_keys: [],
    });
    expect(res.success).toBe(false);
  });

  it("rejects oversized description (>2000 chars) and too many media keys (>3)", () => {
    const res = submitPublicReportSchema.safeParse({
      qr_token: "abcdefghij.1234567890",
      zone_id: "zone_1",
      category: "CROWDING",
      description: "a".repeat(2001),
      anonymous: true,
      consent_acknowledged: true,
      media_keys: ["a/b.jpg", "a/c.jpg", "a/d.jpg", "a/e.jpg"],
    });
    expect(res.success).toBe(false);
  });

  it("rejects unsupported image MIME type or oversized upload", () => {
    expect(
      uploadUrlRequestSchema.safeParse({
        event_id: "evt_1",
        content_type: "application/pdf",
        file_size_bytes: 1024,
      }).success
    ).toBe(false);

    expect(
      uploadUrlRequestSchema.safeParse({
        event_id: "evt_1",
        content_type: "image/png",
        file_size_bytes: 6 * 1024 * 1024,
      }).success
    ).toBe(false);
  });
});
