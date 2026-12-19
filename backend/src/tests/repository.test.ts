import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { generateReferenceCode, hashReferenceCode } from "../domain/reference.js";
import { LocalFileRepository } from "../repositories/local-file-repository.js";

describe("LocalFileRepository persistence and report integrity", () => {
  const tempFiles: string[] = [];

  function makeRepo(): { repo: LocalFileRepository; filePath: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "festivesafe-test-"));
    const filePath = path.join(dir, "store.json");
    tempFiles.push(dir);
    return { repo: new LocalFileRepository(filePath), filePath };
  }

  afterEach(() => {
    for (const dir of tempFiles.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("persists events, zones, and reports across repository instances while preserving original_text", async () => {
    const { repo, filePath } = makeRepo();

    const evt = await repo.createEvent({
      name: "Test Harvest Festival",
      description: "Synthetic test event",
      venue: "Exhibition Ground",
      start_at: "2026-12-20T09:00:00.000Z",
      end_at: "2026-12-20T21:00:00.000Z",
      timezone: "Asia/Kolkata",
      status: "ACTIVE",
      created_by: "test-admin",
    });

    const zone = await repo.createZone(evt.event_id, {
      name: "South Food Court",
      description: "Near stage B",
      zone_type: "STANDARD",
      is_active: true,
    });

    const originalText =
      "Heavy crowd bottleneck near the south food court barriers; people unable to move freely.";
    const refCode = generateReferenceCode();
    const refHash = hashReferenceCode(refCode);

    const { report, incident } = await repo.createReportAndIncident({
      event_id: evt.event_id,
      zone_id: zone.zone_id,
      preselected_zone_id: zone.zone_id,
      original_text: originalText,
      category: "CROWDING",
      anonymous: true,
      consent_acknowledged: true,
      media_keys: [],
      reference_code: refCode,
      reporter_reference_hash: refHash,
    });

    // Re-instantiate repository from disk to verify persistence across restarts
    const reloadedRepo = new LocalFileRepository(filePath);
    const incidents = await reloadedRepo.listIncidents(evt.event_id, {
      category: "CROWDING",
    });
    expect(incidents).toHaveLength(1);
    expect(incidents[0]?.incident_id).toBe(incident.incident_id);

    const detail = await reloadedRepo.findIncidentDetailById(incident.incident_id);
    expect(detail?.reports[0]?.original_text).toBe(originalText);
    expect(detail?.reports[0]?.report_id).toBe(report.report_id);

    const publicStatus = await reloadedRepo.getPublicStatus(refHash, refCode);
    expect(publicStatus).toEqual({
      reference_code: refCode,
      public_status: "Received",
      updated_at: report.server_received_at,
      event_name: "Test Harvest Festival",
    });
  });
});
