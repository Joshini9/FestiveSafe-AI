import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { randomUUID } from "crypto";
import { getAnalysisService } from "../ai/index.js";
import { verifyQrToken } from "../domain/qr.js";
import {
  generateReferenceCode,
  hashReferenceCode,
  normalizeReferenceCode,
} from "../domain/reference.js";
import type { PublicQrValidationResult } from "../domain/types.js";
import {
  submitPublicReportSchema,
  uploadUrlRequestSchema,
} from "../domain/validation.js";
import { getRepository } from "../repositories/index.js";
import {
  errorResponse,
  jsonResponse,
  parseAndValidateBody,
} from "./http.js";

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const rawPath = event.rawPath;
  const repo = getRepository();

  if (method === "OPTIONS") {
    return jsonResponse(204, {});
  }

  try {
    // GET /public/qr/{token}
    const qrMatch = rawPath.match(/^\/public\/qr\/([^/]+)$/);
    if (method === "GET" && qrMatch) {
      const token = decodeURIComponent(qrMatch[1]!);
      const payload = verifyQrToken(token);
      if (!payload) {
        return errorResponse(
          400,
          "INVALID_QR_TOKEN",
          "This QR code is invalid or could not be verified"
        );
      }

      const evt = await repo.getEvent(payload.event_id);
      if (!evt || evt.status !== "ACTIVE") {
        return errorResponse(
          404,
          "EVENT_UNAVAILABLE",
          "This event is no longer active for reporting"
        );
      }

      const allZones = await repo.listZones(evt.event_id);
      const activeZones = allZones.filter((z) => z.is_active);

      if (
        payload.zone_id &&
        !activeZones.some((z) => z.zone_id === payload.zone_id)
      ) {
        return errorResponse(
          404,
          "ZONE_INACTIVE",
          "This zone QR code is inactive or no longer available"
        );
      }

      const preselectedZone = payload.zone_id ?? null;

      const result: PublicQrValidationResult = {
        valid: true,
        event: {
          event_id: evt.event_id,
          name: evt.name,
          venue: evt.venue,
          timezone: evt.timezone,
          status: evt.status,
        },
        preselected_zone_id: preselectedZone,
        zones: activeZones.map((z) => ({
          zone_id: z.zone_id,
          name: z.name,
          description: z.description,
          zone_type: z.zone_type,
        })),
      };

      return jsonResponse(200, result);
    }

    // POST /public/reports/upload-url
    if (method === "POST" && rawPath === "/public/reports/upload-url") {
      const parsed = parseAndValidateBody(event, uploadUrlRequestSchema);
      if (!parsed.ok) return parsed.response;

      const evt = await repo.getEvent(parsed.data.event_id);
      if (!evt || evt.status !== "ACTIVE") {
        return errorResponse(
          404,
          "EVENT_UNAVAILABLE",
          "Event not found or unavailable"
        );
      }

      const ext = EXTENSION_BY_MIME[parsed.data.content_type] ?? "bin";
      const mediaKey = `evidence/${evt.event_id}/${randomUUID()}.${ext}`;

      if (repo.mode === "dynamodb" && process.env.EVIDENCE_BUCKET_NAME) {
        const s3 = new S3Client({
          region: process.env.AWS_REGION || "ap-south-1",
        });
        const command = new PutObjectCommand({
          Bucket: process.env.EVIDENCE_BUCKET_NAME,
          Key: mediaKey,
          ContentType: parsed.data.content_type,
        });
        const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 300 });
        return jsonResponse(200, {
          upload_url: uploadUrl,
          media_key: mediaKey,
          expires_in_seconds: 300,
        });
      }

      // Local development upload endpoint (only used when PERSISTENCE_MODE=local)
      const localApiBase =
        process.env.LOCAL_API_BASE_URL || "http://localhost:3001";
      return jsonResponse(200, {
        upload_url: `${localApiBase.replace(/\/$/, "")}/local-uploads/${encodeURIComponent(mediaKey)}`,
        media_key: mediaKey,
        expires_in_seconds: 300,
      });
    }

    // POST /public/reports
    if (method === "POST" && rawPath === "/public/reports") {
      const parsed = parseAndValidateBody(event, submitPublicReportSchema);
      if (!parsed.ok) return parsed.response;

      const qrPayload = verifyQrToken(parsed.data.qr_token);
      if (!qrPayload) {
        return errorResponse(
          400,
          "INVALID_QR_TOKEN",
          "Invalid event QR token"
        );
      }

      const evt = await repo.getEvent(qrPayload.event_id);
      if (!evt || evt.status !== "ACTIVE") {
        return errorResponse(
          404,
          "EVENT_UNAVAILABLE",
          "This event is no longer accepting reports"
        );
      }

      if (qrPayload.zone_id) {
        const qrZone = await repo.getZone(evt.event_id, qrPayload.zone_id);
        if (!qrZone || !qrZone.is_active) {
          return errorResponse(
            400,
            "ZONE_INACTIVE",
            "This zone QR code is inactive or no longer available"
          );
        }
      }

      const zone = await repo.getZone(evt.event_id, parsed.data.zone_id);
      if (!zone || !zone.is_active) {
        return errorResponse(
          400,
          "INVALID_ZONE",
          "Selected zone is not active for this event"
        );
      }

      const expectedMediaPrefix = `evidence/${evt.event_id}/`;
      if (
        parsed.data.media_keys.some(
          (k) => k.includes("..") || !k.startsWith(expectedMediaPrefix)
        )
      ) {
        return errorResponse(
          400,
          "INVALID_MEDIA_KEY",
          "Media keys must belong to the reported event"
        );
      }

      const referenceCode = generateReferenceCode();
      const referenceHash = hashReferenceCode(referenceCode);

      const { report, incident, deduplicated } = await repo.createReportAndIncident({
        event_id: evt.event_id,
        zone_id: zone.zone_id,
        ...(qrPayload.zone_id ? { preselected_zone_id: qrPayload.zone_id } : {}),
        original_text: parsed.data.description,
        category: parsed.data.category,
        anonymous: parsed.data.anonymous,
        consent_acknowledged: parsed.data.consent_acknowledged,
        media_keys: parsed.data.media_keys,
        ...(parsed.data.client_submission_id
          ? { client_submission_id: parsed.data.client_submission_id }
          : {}),
        reference_code: referenceCode,
        reporter_reference_hash: referenceHash,
      });

      if (!deduplicated) {
        // Run AI structuring in a non-blocking failure-isolated wrapper:
        // AI must NEVER prevent or corrupt incident report submission.
        try {
          const aiResult = await getAnalysisService().analyzeIncident({
            original_text: report.original_text,
            reported_category: report.category,
            zone_name: zone.name,
            event_name: evt.name,
          });
          await repo.saveAiAnalysis({
            analysis_id: `ai_${randomUUID().slice(0, 12)}`,
            report_id: report.report_id,
            incident_id: incident.incident_id,
            event_id: evt.event_id,
            status: aiResult.ok ? "COMPLETED" : "FAILED",
            provider: aiResult.provider,
            is_mock: aiResult.is_mock,
            model_id: aiResult.model_id,
            processed_at: aiResult.processed_at,
            ...(aiResult.ok
              ? { structured: aiResult.structured }
              : { error_message: aiResult.error_message }),
            review_status: "PENDING_REVIEW",
          });
        } catch (aiErr) {
          console.error("Non-fatal AI analysis error:", aiErr);
          await repo
            .saveAiAnalysis({
              analysis_id: `ai_${randomUUID().slice(0, 12)}`,
              report_id: report.report_id,
              incident_id: incident.incident_id,
              event_id: evt.event_id,
              status: "FAILED",
              provider: "mock",
              is_mock: true,
              model_id: "unavailable",
              processed_at: new Date().toISOString(),
              error_message: "AI service unavailable during submission",
              review_status: "PENDING_REVIEW",
            })
            .catch(() => {});
        }
      }

      // Return ONLY public confirmation fields — never expose internal IDs or AI data
      return jsonResponse(deduplicated ? 200 : 201, {
        reference_code: report.reference_code,
        server_received_at: report.server_received_at,
        event_name: evt.name,
        zone_name: zone.name,
        public_status: "Received",
        ...(deduplicated ? { deduplicated: true } : {}),
      });
    }

    // GET /public/status/{referenceCode}
    const statusMatch = rawPath.match(/^\/public\/status\/([^/]+)$/);
    if (method === "GET" && statusMatch) {
      const rawCode = decodeURIComponent(statusMatch[1]!);
      const normalized = normalizeReferenceCode(rawCode);
      if (!/^FS-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
        return errorResponse(
          400,
          "INVALID_REFERENCE_CODE",
          "Reference code must match format FS-XXXX-XXXX"
        );
      }

      const hash = hashReferenceCode(normalized);
      const status = await repo.getPublicStatus(hash, normalized);
      if (!status) {
        return errorResponse(
          404,
          "STATUS_NOT_FOUND",
          "No report found for that reference code"
        );
      }

      return jsonResponse(200, status);
    }

    return errorResponse(404, "NOT_FOUND", "Endpoint not found");
  } catch (err) {
    console.error("Public handler error:", err);
    return errorResponse(500, "INTERNAL_ERROR", "An unexpected error occurred");
  }
}
