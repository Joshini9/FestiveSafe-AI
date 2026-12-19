# Testing Strategy — FestiveSafe AI

## 1. Functional Testing
- QR token resolves correct event and preselected zone; attendee can override zone.
- Anonymous report submission persists to backend and returns reference code.
- Offline report queues locally and submits only upon reconnection without false success messages.
- Coordinator queue displays stored report; verification, assignment, acknowledgement, progress, resolution, and audit history persist end to end.

## 2. AI Testing (Phase 3)
- Minimum **30 synthetic reports** covering: Medical Help, Crowding, Blocked Route/Exit, Security Concern, Facility/Infrastructure, incomplete/ambiguous descriptions, varied wording, and prompt-injection attempts.
- Record actual observed model outputs and schema-validation pass/fail without inventing accuracy percentages.
- Verify deterministic rule-based fallback when Bedrock is disabled/unavailable.

## 3. Duplicate / Related-Report Testing (Phase 4)
- Identical reports in same zone; similar descriptions in same zone; identical descriptions in different zones; similar categories in unrelated events; reports outside time window.
- Verify originals are never merged or deleted automatically.

## 4. Security Testing
- Unauthorised API access returns `401`/`403`.
- Responder cannot access or modify another responder's assignment.
- Invalid QR tokens, invalid/oversized file uploads, invalid status transitions, and expired sessions are rejected.

## 5. Failure Testing
- Bedrock unavailable → report still accepted and queued for human review.
- Network disconnection → offline queue preserves draft.
- Map unavailable → zone list remains functional.
