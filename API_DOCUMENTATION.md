# API Documentation — FestiveSafe AI

Base URL: API Gateway HTTP API (`NEXT_PUBLIC_API_BASE_URL`)  
Auth: Cognito JWT (`Authorization: Bearer <id_or_access_token>`) for Organiser/Responder endpoints. Public endpoints require no account and are rate-limited.

## Public Endpoints (Attendees)

- `GET /health` — Service health check.
- `GET /public/qr/{token}` — Validate QR token and return event name, timezone, active zones, and preselected zone.
- `POST /public/reports` — Submit an incident report (returns `reference_code` and `server_received_at`).
- `POST /public/reports/upload-url` — Request a short-lived S3 presigned PUT URL (validated image MIME type & max size).
- `GET /public/status/{referenceCode}` — Limited status lookup (`Received`, `Under review`, `Assigned`, `In progress`, `Resolved`).

## Authenticated Endpoints (Cognito RBAC)

### Events & Zones (`Administrator`)
- `GET /events` — List events.
- `POST /events` — Create event.
- `PATCH /events/{eventId}` — Update event details/timezone/status.
- `POST /events/{eventId}/zones` — Create venue zone (standard, medical aid point, emergency exit).
- `PATCH /events/{eventId}/zones/{zoneId}` — Edit or deactivate zone.
- `POST /events/{eventId}/qr` — Generate signed QR payload for event or zone.

### Coordinator Operations (`Administrator`, `Coordinator`)
- `GET /events/{eventId}/incidents` — List/filter incidents & queue metrics.
- `GET /incidents/{incidentId}` — Full incident detail (original reports, AI analysis, related candidates, assignments, audit history).
- `POST /incidents/{incidentId}/verify` — Verify incident, set/correct category & priority.
- `POST /incidents/{incidentId}/assign` — Assign or reassign responder with acknowledgement deadline.
- `POST /incidents/{incidentId}/status` — Transition incident status (validated state machine + audit record).
- `POST /incidents/{incidentId}/links` — Link related report, confirm duplicate, or mark separate.

### Responder Operations (`Responder`, `Coordinator`, `Administrator`)
- `GET /responder/assignments` — List incidents assigned to the authenticated responder.
- `POST /incidents/{incidentId}/acknowledge` — Record responder acknowledgement timestamp.
- `POST /incidents/{incidentId}/progress` — Move to `IN_PROGRESS` or `RESOLVED` with resolution notes.
