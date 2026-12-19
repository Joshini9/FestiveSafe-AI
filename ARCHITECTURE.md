# Architecture — FestiveSafe AI

## 1. High-Level Architecture

- **Primary AWS Region:** `ap-south-1` (Asia Pacific – Mumbai)
- **Frontend:** Next.js + TypeScript + Tailwind CSS hosted on AWS Amplify Hosting. No AWS credentials in frontend code.
- **Auth:** Amazon Cognito User Pool with groups `Administrator`, `Coordinator`, `Responder`. Attendees submit reports and check status without accounts.
- **API & Compute:** Amazon API Gateway (HTTP API) → AWS Lambda (Node.js 22, ARM64, TypeScript).
- **Database:** Amazon DynamoDB (single-table design, On-Demand capacity).
- **Media:** Private Amazon S3 bucket (`BlockPublicAccess.BLOCK_ALL`) accessed via short-lived presigned PUT/GET URLs.
- **AI:** Amazon Bedrock invoked exclusively from backend Lambda with strict input/output caps, JSON schema validation, and deterministic rule-based fallback.
- **Observability:** Amazon CloudWatch Logs (7-day retention in dev, 14-day in prod to control cost).
- **IaC Choice:** AWS CDK (TypeScript) chosen over AWS SAM so frontend, backend, and infrastructure share TypeScript, Zod schemas, and `npm` tooling without requiring Docker or Python SAM CLI.

## 2. Cost-Control Guardrails

- API Gateway HTTP API instead of REST API.
- Lambda ARM64 with On-Demand DynamoDB (no EC2, NAT Gateways, RDS, or OpenSearch).
- Bedrock called once per report submission (never on page refresh), capped input/output tokens, small model (`apac.amazon.nova-lite-v1:0` APAC cross-Region inference from `ap-south-1`, or available equivalent), and rule-based fallback.
- CloudWatch log retention capped; Amplify builds triggered intentionally at milestones.

## 3. DynamoDB Single-Table Design

**Table Name:** `festivesafe-{stage}-core`  
**Billing Mode:** `PAY_PER_REQUEST` (On-Demand)  
**Primary Key:** `PK` (String), `SK` (String)

### Entity Key Layout

| Entity | PK | SK | Key Attributes |
|---|---|---|---|
| **EVENT** | `EVENT#<event_id>` | `META` | `name`, `description`, `start_at`, `end_at`, `timezone`, `status`, `created_by`, `created_at` |
| **ZONE** | `EVENT#<event_id>` | `ZONE#<zone_id>` | `name`, `description`, `zone_type`, `map_position`, `is_active` |
| **USER** | `USER#<user_id>` | `PROFILE` | `display_name`, `email`, `role`, `status`, `cognito_subject` |
| **REPORT** | `EVENT#<event_id>` | `REPORT#<created_at>#<report_id>` | `report_id`, `zone_id`, `original_text`, `category`, `anonymous`, `media_keys`, `server_received_at`, `submission_status`, `reporter_reference_hash` |
| **INCIDENT** | `EVENT#<event_id>` | `INCIDENT#<incident_id>` | `incident_id`, `category`, `summary`, `priority`, `status`, `zone_id`, `verified_by`, `verified_at`, `created_at`, `updated_at`, `version` |
| **REPORT_INCIDENT_LINK** | `INCIDENT#<incident_id>` | `LINK#REPORT#<report_id>` | `relationship_type` (`PRIMARY` \| `RELATED` \| `DUPLICATE`), `created_at` |
| **ASSIGNMENT** | `INCIDENT#<incident_id>` | `ASSIGN#<assigned_at>#<assignment_id>` | `assignment_id`, `assigned_user_id`, `acknowledgement_deadline`, `acknowledged_at`, `started_at`, `resolved_at`, `resolution_note` |
| **INCIDENT_HISTORY** | `INCIDENT#<incident_id>` | `HIST#<created_at>#<history_id>` | `actor_id`, `action`, `old_value`, `new_value`, `reason`, `created_at` |
| **AI_ANALYSIS** | `REPORT#<report_id>` | `AI#<analysis_id>` | `model`, `extracted_json`, `confidence_band`, `reason_codes`, `created_at` |
| **REFERENCE_LOOKUP** | `REF#<reference_hash>` | `META` | `report_id`, `event_id`, `incident_id`, `public_status`, `updated_at` |

### Global Secondary Indexes (GSIs)

1. **`GSI1` (Event & Status Queue / Active Incidents):**
   - `GSI1PK`: `EVENT#<event_id>#STATUS#<status>` (or `EVENTS` for listing all events with `GSI1SK = <start_at>`)
   - `GSI1SK`: `<updated_at>#<incident_id>`
2. **`GSI2` (Responder Assignments & Cognito Subject Lookup):**
   - `GSI2PK`: `ASSIGNEE#<user_id>` (for responder's active/past assignments) or `COGNITO#<sub>` (for user profile lookup)
   - `GSI2SK`: `<assigned_at>#<incident_id>`

### Access Patterns

1. **Get Event + All Zones:** Query `PK = EVENT#<event_id>` with `SK` begins_with `META` or `ZONE#`.
2. **List Events:** Query `GSI1` where `GSI1PK = EVENTS`.
3. **List Reports for Event (newest first):** Query `PK = EVENT#<event_id>`, `SK` begins_with `REPORT#`, `ScanIndexForward = false`.
4. **Coordinator Incident Queue by Status:** Query `GSI1` where `GSI1PK = EVENT#<event_id>#STATUS#<status>`.
5. **Get Incident Detail (Incident + Linked Reports + Assignments + History):** Query `PK = INCIDENT#<incident_id>` (returns `LINK#`, `ASSIGN#`, `HIST#`) plus `GetItem` `PK = EVENT#<event_id>, SK = INCIDENT#<incident_id>`.
6. **Get Responder Assignments:** Query `GSI2` where `GSI2PK = ASSIGNEE#<user_id>`.
7. **Reporter Status Lookup:** `GetItem` `PK = REF#<sha256(reference_code + salt)>`, `SK = META` (returns only limited `public_status`).
8. **Get AI Analysis for Report:** Query `PK = REPORT#<report_id>`, `SK` begins_with `AI#`.

### Concurrency Control

- Incident status transitions and assignments use DynamoDB `ConditionExpression` (`#version = :expectedVersion` and `attribute_exists(PK)`) to prevent race conditions and invalid transitions.
- Original `REPORT` items are immutable once written; AI summaries never overwrite `original_text`.
