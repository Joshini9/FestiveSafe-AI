# Implementation Plan — FestiveSafe AI

Target Deadline: **December 20, 2026, 23:59 IST**  
Priority Order: **P0 (Core Workflow)** → **P1 (AI, Related Reports, Responder Accountability)** → **P2 (Zone Map & Polish)**

## Phases

- **Phase 0 — Inspection & Foundation (Current):** Repo structure (`frontend/`, `backend/`, `infra/`), TypeScript & lint configs, DynamoDB single-table design, CDK stack definitions (un-deployed), and core docs.
- **Phase 1 — Core Working Application (P0):** Landing page, Cognito auth integration, Event & Zone management, QR generation/validation, mobile-first Attendee reporting (offline queue + 112 banner), backend persistence, reference code & public status lookup, Coordinator incident queue.
- **Phase 2 — Incident Workflow (P0):** Human verification, priority setting, responder assignment, backend-validated lifecycle (`REPORTED → NEEDS_REVIEW → VERIFIED → ASSIGNED → ACKNOWLEDGED → IN_PROGRESS → RESOLVED → CLOSED`), `INCIDENT_HISTORY` audit log, filters/search.
- **Phase 3 — AI Integration (P1):** Bedrock Lambda integration (`ap-south-1`), structured JSON extraction, Zod schema validation, prompt-injection resilience, deterministic rule-based fallback.
- **Phase 4 — Related-Report Detection (P1):** Lightweight keyword/zone/category/time-window similarity engine, candidate display, coordinator actions (link related / confirm duplicate / keep separate) preserving all originals.
- **Phase 5 — Responder Accountability (P1):** Responder dashboard, assignment acknowledgement, deadline & overdue detection, escalation/reassignment, progress & resolution notes.
- **Phase 6 — Zone View & Polish (P2):** Static venue map with Reported Incident Clusters, exits, medical aid points, accessibility & error-state polish.
- **Phase 7 — Deployment & Final Testing:** Approved AWS provisioning (`ap-south-1`), 30+ synthetic AI tests, duplicate/security/failure tests, Winter Lights Festival demo data.
