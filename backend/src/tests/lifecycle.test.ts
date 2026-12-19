import { describe, expect, it } from "vitest";
import { canTransitionStatus, getAllowedNextStatuses } from "../domain/lifecycle.js";

describe("Phase 2A Incident lifecycle state machine", () => {
  it("allows every valid lifecycle transition", () => {
    expect(canTransitionStatus("RECEIVED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionStatus("RECEIVED", "VERIFIED")).toBe(true);
    expect(canTransitionStatus("RECEIVED", "REJECTED")).toBe(true);
    expect(canTransitionStatus("UNDER_REVIEW", "VERIFIED")).toBe(true);
    expect(canTransitionStatus("UNDER_REVIEW", "REJECTED")).toBe(true);
    expect(canTransitionStatus("VERIFIED", "ASSIGNED")).toBe(true);
    expect(canTransitionStatus("VERIFIED", "IN_PROGRESS")).toBe(true);
    expect(canTransitionStatus("VERIFIED", "REJECTED")).toBe(true);
    expect(canTransitionStatus("ASSIGNED", "IN_PROGRESS")).toBe(true);
    expect(canTransitionStatus("ASSIGNED", "VERIFIED")).toBe(true);
    expect(canTransitionStatus("ASSIGNED", "REJECTED")).toBe(true);
    expect(canTransitionStatus("IN_PROGRESS", "RESOLVED")).toBe(true);
    expect(canTransitionStatus("IN_PROGRESS", "ASSIGNED")).toBe(true);
    expect(canTransitionStatus("RESOLVED", "UNDER_REVIEW")).toBe(true);
    expect(canTransitionStatus("REJECTED", "UNDER_REVIEW")).toBe(true);
  });

  it("blocks invalid direct jumps", () => {
    expect(canTransitionStatus("RECEIVED", "RESOLVED")).toBe(false);
    expect(canTransitionStatus("RECEIVED", "IN_PROGRESS")).toBe(false);
    expect(canTransitionStatus("RECEIVED", "ASSIGNED")).toBe(false);
    expect(canTransitionStatus("UNDER_REVIEW", "IN_PROGRESS")).toBe(false);
    expect(canTransitionStatus("UNDER_REVIEW", "RESOLVED")).toBe(false);
    expect(canTransitionStatus("RESOLVED", "REJECTED")).toBe(false);
    expect(getAllowedNextStatuses("RECEIVED")).toEqual([
      "UNDER_REVIEW",
      "VERIFIED",
      "REJECTED",
    ]);
  });
});
