import { z } from "zod";
import {
  ACTOR_ROLES,
  CONFIDENCE_BANDS,
  EVENT_STATUSES,
  INCIDENT_CATEGORIES,
  INCIDENT_STATUSES,
  PRIORITIES,
  RESPONDER_STATUSES,
  ZONE_TYPES,
} from "./types.js";

export const MAX_JSON_BODY_BYTES = 64 * 1024; // 64 KB
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const createEventSchema = z.object({
  name: z.string().trim().min(3, "Event name must be at least 3 characters").max(120),
  description: z.string().trim().min(1, "Description is required").max(1000),
  venue: z.string().trim().min(2, "Venue is required").max(200),
  start_at: z.string().datetime({ message: "Valid ISO start_at timestamp required" }).max(40),
  end_at: z.string().datetime({ message: "Valid ISO end_at timestamp required" }).max(40),
  timezone: z.string().trim().min(2).max(64).default("Asia/Kolkata"),
  status: z.enum(EVENT_STATUSES).default("ACTIVE"),
});

export const updateEventSchema = createEventSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be provided to update" }
);

export const createZoneSchema = z.object({
  name: z.string().trim().min(2, "Zone name must be at least 2 characters").max(100),
  description: z.string().trim().max(500).default(""),
  zone_type: z.enum(ZONE_TYPES).default("STANDARD"),
  map_position: z
    .object({
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
    })
    .optional(),
  is_active: z.boolean().default(true),
});

export const updateZoneSchema = createZoneSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be provided to update" }
);

export const grantEventMemberSchema = z.object({
  user_id: z.string().trim().min(1).max(64),
});

export const generateQrSchema = z.object({
  zone_id: z.string().trim().min(1).max(64).optional(),
});

export const uploadUrlRequestSchema = z.object({
  event_id: z.string().trim().min(1).max(64),
  content_type: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  file_size_bytes: z
    .number()
    .int()
    .positive()
    .max(MAX_UPLOAD_BYTES, "Image must be 5 MB or smaller"),
});

export const submitPublicReportSchema = z.object({
  qr_token: z.string().trim().min(10, "Valid QR token is required").max(512),
  zone_id: z.string().trim().min(1, "Zone selection is required").max(64),
  category: z.enum(INCIDENT_CATEGORIES),
  description: z
    .string()
    .trim()
    .min(10, "Please describe the incident in at least 10 characters")
    .max(2000, "Description must not exceed 2000 characters"),
  anonymous: z.boolean().default(true),
  consent_acknowledged: z.literal(true, {
    errorMap: () => ({
      message: "You must acknowledge the reporting & emergency 112 notice",
    }),
  }),
  media_keys: z
    .array(
      z
        .string()
        .trim()
        .min(3)
        .max(256)
        .regex(/^[a-zA-Z0-9/_\-.]+$/, "Invalid media key format")
        .refine((k) => !k.includes(".."), "Invalid media key path")
    )
    .max(3, "At most 3 photographs can be attached")
    .default([]),
  client_submission_id: z.string().trim().min(8).max(64).optional(),
});

export const listIncidentsQuerySchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  zone_id: z.string().trim().max(64).optional(),
  search: z.string().trim().max(100).optional(),
});

export const transitionStatusSchema = z
  .object({
    status: z.enum(INCIDENT_STATUSES),
    expected_version: z.number().int().positive(),
    reason: z.string().trim().max(500).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) =>
      data.status !== "REJECTED" ||
      (typeof data.reason === "string" && data.reason.trim().length >= 5),
    {
      message: "A rejection reason of at least 5 characters is required",
      path: ["reason"],
    }
  );

export const updatePrioritySchema = z.object({
  priority: z.enum(PRIORITIES),
  expected_version: z.number().int().positive(),
  note: z.string().trim().max(1000).optional(),
});

export const addCoordinatorNoteSchema = z.object({
  note: z
    .string()
    .trim()
    .min(2, "Note must be at least 2 characters")
    .max(1000, "Note must not exceed 1000 characters"),
  expected_version: z.number().int().positive(),
});

export const createResponderSchema = z.object({
  name: z.string().trim().min(2, "Responder name is required").max(80),
  contact: z.string().trim().min(3, "Contact info is required").max(120),
  status: z.enum(RESPONDER_STATUSES).default("AVAILABLE"),
});

export const updateResponderStatusSchema = z.object({
  status: z.enum(RESPONDER_STATUSES),
});

export const assignIncidentSchema = z.object({
  responder_id: z.string().trim().min(1, "Responder ID is required").max(64),
  expected_version: z.number().int().positive(),
  acknowledgement_deadline_minutes: z
    .number()
    .int()
    .min(1)
    .max(1440)
    .default(10),
  note: z.string().trim().max(500).optional(),
});

export const submitCompletionSchema = z.object({
  resolution_notes: z
    .string()
    .trim()
    .min(5, "Resolution notes must be at least 5 characters")
    .max(1000, "Resolution notes must not exceed 1000 characters"),
});

export const reviewCompletionSchema = z
  .object({
    assignment_id: z.string().trim().min(1).max(64),
    decision: z.enum(["APPROVE", "REJECT"]),
    expected_version: z.number().int().positive(),
    note: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.decision !== "REJECT" ||
      (typeof data.note === "string" && data.note.trim().length >= 5),
    {
      message: "A note of at least 5 characters is required when rejecting completion",
      path: ["note"],
    }
  );

export const listAuditQuerySchema = z.object({
  action: z.string().trim().max(64).optional(),
  actor_id: z.string().trim().max(64).optional(),
  actor_role: z.enum(ACTOR_ROLES).optional(),
  incident_id: z.string().trim().max(64).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
});

export const aiStructuredOutputSchema = z.object({
  suggested_category: z.enum(INCIDENT_CATEGORIES),
  summary: z.string().trim().min(5).max(300),
  suggested_urgency: z.enum(PRIORITIES),
  confidence_score: z.number().min(0).max(1).optional(),
  recommended_attention: z.string().trim().min(3).max(240).optional(),
  keywords: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  location_clues: z.array(z.string().trim().min(1).max(120)).max(5),
  missing_information: z.array(z.string().trim().min(1).max(160)).max(5),
  language_detected: z.string().trim().min(2).max(40),
  confidence_band: z.enum(CONFIDENCE_BANDS),
  explanation: z.string().trim().min(5).max(400),
});

export const reviewAiAnalysisSchema = z.object({
  decision: z.enum(["ACCEPT", "MODIFY", "REJECT"]),
  expected_version: z.number().int().positive(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  note: z.string().trim().max(500).optional(),
});

export const linkIncidentSchema = z.object({
  target_incident_id: z.string().trim().min(1, "Target incident ID is required").max(64),
  relationship_type: z.enum(["RELATED", "DUPLICATE", "SEPARATE"]),
  expected_version: z.number().int().positive(),
  note: z.string().trim().max(500).optional(),
});
