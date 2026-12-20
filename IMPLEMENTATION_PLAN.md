# Implementation Plan — FestiveSafe AI

Target Deadline: **December 20, 2026, 23:59 IST**  
Priority Order: **P0 (Core Workflow)** → **P1 (AI, Related Reports, Responder Accountability)** → **P2 (Zone Map & Polish)**

## Phases & Current Status

- **Phase 0 — Inspection & Foundation (Complete):** Repo structure (`frontend/`, `backend/`, `infra/`), TypeScript & lint configs, DynamoDB single-table design, CDK stack definitions, and core docs.
- **Phase 1 — Core Working Application (Complete):** Landing page, Cognito + local-dev auth integration, Event & Zone management, HMAC QR generation/validation with TTL, mobile-first Attendee reporting (IndexedDB offline queue with auto-retry + deduplication, up to 3 photos, India `112` banner), backend persistence, reference code & public status lookup, Coordinator incident queue.
- **Phase 2 — Incident Workflow & Unified Audit (Complete):** Human verification, priority setting, responder assignment/reassignment, backend-validated lifecycle (`RECEIVED → UNDER_REVIEW → VERIFIED → ASSIGNED → IN_PROGRESS → RESOLVED / REJECTED`), optimistic concurrency (`version`), `INCIDENT_HISTORY` & `EVENT_AUDIT` append-only logs, queue/audit filters.
- **Phase 3 — AI Integration (Complete Locally / Bedrock Ready):** Bedrock Lambda integration (`apac.amazon.nova-lite-v1:0`, `ap-south-1`), structured JSON extraction, Zod schema validation, `<untrusted_attendee_report>` prompt-injection isolation, deterministic `LocalMockIncidentAnalysisService` fallback, coordinator Accept/Modify/Reject/Retry controls.
- **Phase 4 — Related-Report Detection (Complete):** Keyword/zone/category/time-window similarity engine (`domain/similarity.ts`), `related_candidates` & `linked_incidents` in `IncidentDetail`, `POST /incidents/{incidentId}/links` (`RELATED`, `DUPLICATE`, `SEPARATE`) preserving all originals, coordinator UI controls.
- **Phase 5 — Responder Accountability (Complete):** Responder dashboard, assignment acknowledgement, overdue detection (`is_overdue`), reassignment, `Acknowledge → Start Work → Submit Completion` with coordinator approval/rework flow.
- **Phase 6 — Zone View & Polish (Complete):** Static SVG/grid Venue Zone Map (`VenueZoneMap`) with `map_position` editor on `/events`, incident cluster markers (`MEDICAL_AID`, `EMERGENCY_EXIT`, `STANDARD`), click-to-inspect zone incidents, and fallback zone directory when coordinates are unset.
- **Phase 7 — Packaging & Verification (Local Complete; Live AWS Deploy Pending Approval):** esbuild Lambda bundling in CDK (`zod` + SDKs included), API Gateway throttling, Cognito `USER#PROFILE` scoping, 26 Vitest unit/integration tests passing (including 30 synthetic AI tests). Live AWS deployment (`cdk deploy`) and live Bedrock verification require explicit user deployment approval.
