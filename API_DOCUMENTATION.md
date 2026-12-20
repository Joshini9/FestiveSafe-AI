# API Documentation — FestiveSafe AI

Base URL: `NEXT_PUBLIC_API_BASE_URL` (local dev: `http://localhost:3001`, AWS: API Gateway HTTP API endpoint).  
Auth: `Authorization: Bearer <token>` (Cognito RS256 access token in AWS; signed `fsdev.*` token in local development mode). Public attendee endpoints require no authentication and are throttled in API Gateway.

## Health & Auth

- `GET /health` — Service health check (`persistenceMode`, `region`, `timestamp`).
- `GET /auth/me` — Verify Bearer token and return authenticated `AuthContext` (`user_id`, `role`, `assigned_event_ids`, `responder_id?`, `auth_mode`).
- `GET /auth/local/users` *(local dev only, 403 in Cognito/DynamoDB mode)* — List local development users.
- `POST /auth/local/login` *(local dev only, 403 in Cognito/DynamoDB mode)* — Issue signed local-dev session token for `{ user_id }`.

## Public Endpoints (Attendees — No Account Required)

- `GET /public/qr/{token}` — Verify HMAC-SHA256 QR token + TTL + active event + active preselected zone; return event details, `preselected_zone_id`, and active `zones`.
- `POST /public/reports/upload-url` — Request a short-lived S3 presigned PUT URL (or local `/local-uploads/` URL in local mode). Validates `image/jpeg`, `image/png`, `image/webp`, max `5 MB`.
- `POST /public/reports` — Submit an incident report (`qr_token`, `zone_id`, `category`, `description`, `anonymous`, `consent_acknowledged: true`, `media_keys` [0..3], optional `client_submission_id` for offline retry idempotency). Returns `{ reference_code, server_received_at, event_name, zone_name, public_status, deduplicated? }`.
- `GET /public/status/{referenceCode}` — Limited public status lookup (`Received`, `Under review`, `Verified`, `Assigned`, `In progress`, `Resolved`, `Closed`). Never exposes internal notes, AI fields, or internal IDs.

## Events, Zones & QR (`EVENT_ADMIN` for mutations; assigned members for reads)

- `GET /events` — List events assigned to the authenticated user.
- `POST /events` *(EVENT_ADMIN)* — Create event and automatically grant creator event access.
- `PATCH /events/{eventId}` *(EVENT_ADMIN + event access)* — Update event name, description, venue, schedule, timezone, or status (`DRAFT`/`ACTIVE`/`ARCHIVED`).
- `GET /events/{eventId}/zones` *(any assigned role)* — List zones for an event.
- `POST /events/{eventId}/zones` *(EVENT_ADMIN + event access)* — Create zone (`STANDARD`, `MEDICAL_AID`, `EMERGENCY_EXIT`) with optional `map_position: { x, y }`.
- `PATCH /events/{eventId}/zones/{zoneId}` *(EVENT_ADMIN + event access)* — Edit zone details, `map_position`, or `is_active`.
- `POST /events/{eventId}/qr` *(EVENT_ADMIN + event access)* — Generate signed QR token and `report_url` for an event or active zone.
- `GET /events/{eventId}/members` / `POST /events/{eventId}/members` *(EVENT_ADMIN, local dev)* — Inspect and grant local-dev user access to an event.

## Coordinator Incident Operations (`COORDINATOR` for mutations; `COORDINATOR` or `EVENT_ADMIN` for reads)

- `GET /events/{eventId}/incidents` — List/filter incidents (`status`, `category`, `priority`, `zone_id`, `search`) with zone names and latest AI status metadata.
- `GET /incidents/{incidentId}` — Full incident detail: immutable `reports`, `notes`, `history`, `assignments`, `ai_analysis`, `linked_incidents`, `related_candidates`, `media_urls`, and `allowed_next_statuses`.
- `POST` / `PATCH /incidents/{incidentId}/status` — Transition incident status (`RECEIVED`, `UNDER_REVIEW`, `VERIFIED`, `ASSIGNED`, `IN_PROGRESS`, `RESOLVED`, `REJECTED`) with `expected_version` optimistic locking (`409` on conflict) and mandatory `reason` (>=5 chars) for `REJECTED`.
- `PATCH` / `POST /incidents/{incidentId}/priority` — Update priority (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) with `expected_version`.
- `POST /incidents/{incidentId}/notes` — Append internal coordinator note with `expected_version`.
- `POST /incidents/{incidentId}/assign` — Assign or reassign an `AVAILABLE` event responder with `acknowledgement_deadline_minutes` and `expected_version`.
- `POST /incidents/{incidentId}/review-completion` — `APPROVE` (marks incident `RESOLVED`, closes assignment, frees responder) or `REJECT` (requests rework, returns assignment to `IN_PROGRESS`) with `expected_version`.
- `POST /incidents/{incidentId}/ai-review` — `ACCEPT`, `MODIFY`, or `REJECT` AI suggestion with optional `category`, `priority`, `note`, and `expected_version`.
- `POST /incidents/{incidentId}/ai-retry` — Re-run AI structuring on the incident's primary report.
- `POST /incidents/{incidentId}/links` — Link same-event incident as `RELATED` or `DUPLICATE`, or mark `SEPARATE` (`{ target_incident_id, relationship_type, expected_version, note? }`).
- `GET /events/{eventId}/audit` — Query append-only event audit history (`action`, `actor_id`, `actor_role`, `incident_id`, `from`, `to`). Non-`GET` methods return `405 AUDIT_IMMUTABLE`.

## Responder Operations (`RESPONDER` for self-actions; `COORDINATOR`/`EVENT_ADMIN` for roster reads)

- `GET /events/{eventId}/responders` — List responders for an event.
- `POST /events/{eventId}/responders` *(EVENT_ADMIN)* — Add responder to event roster.
- `PATCH /responders/{responderId}/status` *(EVENT_ADMIN)* — Update responder availability (`AVAILABLE`, `BUSY`, `OFF_DUTY`).
- `GET /responders/{responderId}/assignments` — List assignments (`RESPONDER` restricted to own `responder_id`) plus `responder` profile and `is_overdue` flag.
- `POST /assignments/{assignmentId}/acknowledge` *(RESPONDER, own assignment only)* — Record acknowledgement timestamp.
- `POST /assignments/{assignmentId}/start` *(RESPONDER, own assignment only)* — Transition assignment & incident to `IN_PROGRESS`.
- `POST /assignments/{assignmentId}/complete` *(RESPONDER, own assignment only)* — Submit `resolution_notes` for coordinator review (`COMPLETION_SUBMITTED`).
