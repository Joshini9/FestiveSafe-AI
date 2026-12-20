# FestiveSafe AI

AI-assisted event safety incident reporting and response coordination platform for public celebrations, college festivals, and cultural gatherings.

> **Important:** FestiveSafe AI is an organiser coordination tool. It does **not** replace emergency services. For immediate emergencies in India, call **112** directly.

## Core Workflow

`Attendee QR Scan → Zone Identification → Incident Submission (Online or IndexedDB Offline Queue) → Backend Persistence → AI-Assisted Structuring → Related/Duplicate Candidate Detection → Human Verification → Responder Assignment → Acknowledgement & Progress → Resolution Review → Unified Audit History`

## Key Features

- **QR-Anchored Zone Reporting (`/report`)**: Signed HMAC-SHA256 QR tokens with TTL, preselected zone + manual override, up to 3 photos (JPEG/PNG/WebP, 5 MB max), anonymous reporting, India `112` safety notice, and **IndexedDB offline queue** with automatic reconnection sync and client-submission deduplication.
- **Public Reference Status Tracking (`/status`)**: Salted SHA-256 reference code (`FS-XXXX-XXXX`) lookup returning only limited non-sensitive status (`Received`, `Under review`, `Verified`, `Assigned`, `In progress`, `Resolved`, `Closed`).
- **Event, Zone & QR Administration (`/events`)**: Create/edit events (`DRAFT`/`ACTIVE`/`ARCHIVED`), configure zones (`STANDARD`, `MEDICAL_AID`, `EMERGENCY_EXIT`) with `map_position` coordinates, generate/export QR codes (SVG/PNG/printable poster), and manage event responders & team access.
- **Coordinator Queue, AI Review, Related Links & Venue Map (`/coordinator`)**: Split queue & detail view, filters, optimistic locking (`version`), lifecycle transitions, priority/notes, AI advisory panel (`Accept`/`Modify`/`Reject`/retry), related & duplicate report linking (preserving all originals), static SVG/grid Venue Zone Map with incident clusters & fallback directory, and immutable incident/event audit logs.
- **Responder Dashboard (`/responder`)**: Strict self-assignment isolation, overdue acknowledgement detection, `Acknowledge → Start Work → Submit Completion` workflow with coordinator rework/approval loop.

## Tech Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, `qrcode`, `lucide-react`
- **Backend:** AWS Lambda (Node.js 22, ARM64, TypeScript, esbuild-bundled) behind Amazon API Gateway HTTP API (plus local Node HTTP dev server)
- **Database:** Amazon DynamoDB (single-table design, On-Demand billing) / local JSON adapter (`LocalFileRepository`)
- **Auth:** Amazon Cognito User Pools (RS256 JWKS verification + `USER#PROFILE` event scoping) and isolated local-dev auth (`AUTH_MODE=local_dev`)
- **Storage:** Amazon S3 (private evidence bucket with short-lived presigned PUT/GET URLs) / local `/local-uploads/` dev storage
- **AI:** Amazon Bedrock (`apac.amazon.nova-lite-v1:0` in `ap-south-1`, failure-isolated, Zod-validated) with deterministic `LocalMockIncidentAnalysisService` fallback
- **IaC:** AWS CDK (TypeScript) targeting `ap-south-1` (Asia Pacific – Mumbai)

## Project Structure

- `frontend/` — Next.js mobile-first attendee UI & organiser/responder dashboards
- `backend/` — Lambda handlers, domain state machine, similarity engine, DynamoDB & local repositories, Bedrock/mock AI services & Vitest tests
- `infra/` — AWS CDK (TypeScript) infrastructure definitions (`dev` / `prod`)

## Local Setup & Running

1. **Install dependencies** in each workspace:
   ```powershell
   cd FestiveSafe-AI\backend; npm install
   cd ..\frontend; npm install
   cd ..\infra; npm install
   ```
2. **Environment configuration** (optional for local dev — safe defaults work out of the box):
   - Copy `.env.example` to `frontend\.env.local` and/or `backend\.env` as needed.
   - Local dev defaults: `PERSISTENCE_MODE=local`, `AUTH_MODE=local_dev`, `BEDROCK_ENABLED=false`, API at `http://localhost:3001`, App at `http://localhost:3000`.
3. **Run Backend (Terminal 1)**:
   ```powershell
   cd FestiveSafe-AI\backend
   npm run dev
   ```
4. **Run Frontend (Terminal 2)**:
   ```powershell
   cd FestiveSafe-AI\frontend
   npm run dev
   ```
5. **Run All Checks & Tests**:
   ```powershell
   cd FestiveSafe-AI\backend; npm run typecheck; npm test; npm run build:lambda
   cd ..\frontend; npx tsc --noEmit; npm run lint; npm run build
   cd ..\infra; npm run typecheck; npx cdk synth
   ```

## AWS Deployment Prerequisites

- **Do not deploy with placeholder secrets.** Supply required CDK parameters `QrSigningSecret` (min 32 chars) and `ReferenceHashSalt` (min 16 chars) at deploy time:
  ```powershell
  cd FestiveSafe-AI\infra
  npx cdk deploy --parameters QrSigningSecret=<strong-32+-char-secret> --parameters ReferenceHashSalt=<strong-16+-char-salt>
  ```
- Enable Amazon Bedrock model access for `apac.amazon.nova-lite-v1:0` in `ap-south-1` and set `BEDROCK_ENABLED=true` on `PublicFunction` / `IncidentsFunction` only when ready for live AI.
- Create Cognito users in `Administrator`, `Coordinator`, or `Responder` groups and seed `USER#<id>/PROFILE` (`GSI2PK = COGNITO#<sub>`) or custom attributes (`custom:event_ids`, `custom:responder_id`) for event-level access.
- Deploy `frontend/` to AWS Amplify Hosting with `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, and `NEXT_PUBLIC_COGNITO_REGION` set from CDK outputs.

## Known Limitations

- Live AWS Cognito, DynamoDB, S3, and Bedrock integrations are verified via unit/mocked tests and CDK synthesis, not against a live AWS account in this workspace.
- In local-dev mode, `/local-uploads/` stores uploaded images on local disk under `backend/.local-data/uploads/`.

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System architecture, AWS services, and DynamoDB single-table design
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — Phased delivery roadmap (Phases 0–7)
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) — HTTP API endpoints and auth model
- [TESTING.md](./TESTING.md) — Functional, AI, duplicate, security, and failure test plan
