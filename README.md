# FestiveSafe AI

AI-assisted event safety incident reporting and response coordination platform for public celebrations, college festivals, and cultural gatherings.

> **Important:** FestiveSafe AI is an organiser coordination tool. It does **not** replace emergency services. For immediate emergencies in India, call **112** directly.

## Core Workflow

`Attendee QR Scan → Zone Identification → Incident Submission → Backend Persistence → AI-Assisted Structuring → Possible Duplicate Identification → Human Verification → Responder Assignment → Acknowledgement → Incident Resolution → Audit History`

## Tech Stack

- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS (deployed via AWS Amplify Hosting)
- **Backend:** AWS Lambda (Node.js 22, ARM64, TypeScript) behind Amazon API Gateway HTTP API
- **Database:** Amazon DynamoDB (single-table design, On-Demand billing)
- **Auth:** Amazon Cognito User Pools (Administrator, Coordinator, Responder; attendees require no account)
- **Storage:** Amazon S3 (private evidence bucket with short-lived presigned URLs)
- **AI:** Amazon Bedrock (called exclusively from backend Lambda, with deterministic rule-based fallback)
- **IaC:** AWS CDK (TypeScript) targeting `ap-south-1` (Asia Pacific – Mumbai)

## Project Structure

- `frontend/` — Next.js mobile-first attendee UI & organiser/responder dashboards
- `backend/` — Lambda handlers, domain state machine, DynamoDB repository, Bedrock client & tests
- `infra/` — AWS CDK (TypeScript) infrastructure definitions (`dev` / `prod`)

## Local Setup (Phase 0)

1. Install dependencies in each workspace:
   ```powershell
   cd frontend; npm install
   cd ..\backend; npm install
   cd ..\infra; npm install
   ```
2. Copy `.env.example` to `.env.local` in `frontend/` as needed.
3. Run the frontend locally:
   ```powershell
   cd frontend; npm run dev
   ```
4. Run checks:
   ```powershell
   cd frontend; npm run lint; npx tsc --noEmit
   cd ..\backend; npm run typecheck; npm test
   cd ..\infra; npm run build; npx cdk synth
   ```

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System architecture, AWS services, and DynamoDB single-table design
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — Phased delivery roadmap (Phases 0–7)
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) — HTTP API endpoints and auth model
- [TESTING.md](./TESTING.md) — Functional, AI, duplicate, security, and failure test plan
