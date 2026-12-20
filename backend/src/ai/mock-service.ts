import type { IncidentCategory, Priority } from "../domain/types.js";
import { aiStructuredOutputSchema } from "../domain/validation.js";
import type {
  AiAnalysisAttemptResult,
  AnalyzeIncidentInput,
  IncidentAnalysisService,
} from "./service.js";

/**
 * Deterministic local mock AI service for development without AWS Bedrock.
 * Results are always explicitly marked with provider="mock" and is_mock=true.
 */
export class LocalMockIncidentAnalysisService
  implements IncidentAnalysisService
{
  private readonly modelId = "mock-deterministic-v1";

  async analyzeIncident(
    input: AnalyzeIncidentInput
  ): Promise<AiAnalysisAttemptResult> {
    const processedAt = new Date().toISOString();

    if (input.original_text.includes("[SIMULATE_AI_FAILURE]")) {
      return {
        ok: false,
        provider: "mock",
        is_mock: true,
        model_id: this.modelId,
        processed_at: processedAt,
        error_message:
          "Simulated AI failure for local development testing (MOCK AI)",
      };
    }

    const lower = input.original_text.toLowerCase();

    let suggestedCategory: IncidentCategory = input.reported_category;
    let suggestedUrgency: Priority = "MEDIUM";
    let confidenceBand: "LOW" | "MEDIUM" | "HIGH" = "MEDIUM";

    if (
      /\b(faint|fainted|injured|injury|bleeding|medical|unconscious|twisted|ambulance|breath)\b/.test(
        lower
      )
    ) {
      suggestedCategory = "MEDICAL";
      suggestedUrgency = /\b(unconscious|bleeding|not breathing|severe)\b/.test(
        lower
      )
        ? "CRITICAL"
        : "HIGH";
      confidenceBand = "HIGH";
    } else if (
      /\b(crowd|crush|bottleneck|stampede|overcrowded|packed|pushing)\b/.test(
        lower
      )
    ) {
      suggestedCategory = "CROWDING";
      suggestedUrgency = /\b(crush|stampede|trapped)\b/.test(lower)
        ? "CRITICAL"
        : "HIGH";
      confidenceBand = "HIGH";
    } else if (/\b(blocked|exit|barricade|locked|obstruction)\b/.test(lower)) {
      suggestedCategory = "BLOCKED_ROUTE";
      suggestedUrgency = "HIGH";
      confidenceBand = "MEDIUM";
    } else if (/\b(fight|weapon|suspicious|theft|harass|security)\b/.test(lower)) {
      suggestedCategory = "SECURITY";
      suggestedUrgency = "HIGH";
      confidenceBand = "MEDIUM";
    } else if (/\b(light|power|cable|spark|water|toilet|broken)\b/.test(lower)) {
      suggestedCategory = "FACILITY";
      suggestedUrgency = /\b(spark|shock|fire|exposed)\b/.test(lower)
        ? "HIGH"
        : "LOW";
      confidenceBand = "MEDIUM";
    } else if (/\b(lost|missing|child|wallet|bag|phone|separated)\b/.test(lower)) {
      suggestedCategory = "LOST_ITEM";
      suggestedUrgency = /\b(child|kid|elderly|minor)\b/.test(lower)
        ? "HIGH"
        : "LOW";
      confidenceBand = "MEDIUM";
    }

    const clues: string[] = [];
    if (input.zone_name) clues.push(`Zone: ${input.zone_name}`);
    const nearMatch = input.original_text.match(
      /\b(near|by|at|outside|behind)\s+([a-zA-Z0-9\s]{3,30})/i
    );
    if (nearMatch?.[0]) {
      clues.push(nearMatch[0].trim().slice(0, 80));
    }

    const missing: string[] = [];
    if (!/\b(\d+|one|two|three|several|many)\b/i.test(lower)) {
      missing.push("Approximate number of people affected");
    }
    if (suggestedCategory === "MEDICAL" && !/\b(conscious|breathing)\b/.test(lower)) {
      missing.push("Whether affected person is conscious and breathing");
    }
    if (missing.length === 0) {
      missing.push("Visual confirmation from nearest zone marshall");
    }

    const keywordCandidates = (
      lower.match(
        /\b(faint|fainted|injured|injury|bleeding|medical|unconscious|twisted|ambulance|breath|crowd|crush|bottleneck|stampede|overcrowded|packed|pushing|blocked|exit|barricade|locked|obstruction|fight|weapon|suspicious|theft|harass|security|light|power|cable|spark|water|toilet|broken|lost|missing|child|wallet|bag|phone|gate|stage)\b/g
      ) ?? []
    ).filter((v, idx, arr) => arr.indexOf(v) === idx);
    const keywords =
      keywordCandidates.length > 0
        ? keywordCandidates.slice(0, 6)
        : [suggestedCategory.toLowerCase()];

    const confidenceScore =
      confidenceBand === "HIGH" ? 0.88 : confidenceBand === "MEDIUM" ? 0.72 : 0.48;

    const recommendedAttention =
      suggestedUrgency === "CRITICAL"
        ? "Immediate coordinator verification and nearest responder dispatch; advise calling 112 if life-threatening."
        : suggestedUrgency === "HIGH"
          ? "Prioritize coordinator review and assign an available zone responder."
          : suggestedUrgency === "MEDIUM"
            ? "Verify zone details and assign responder when available."
            : "Log for routine zone check by facility or volunteer staff.";

    const trimmed = input.original_text.trim();
    const summary =
      trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed;

    const candidate = {
      suggested_category: suggestedCategory,
      summary,
      suggested_urgency: suggestedUrgency,
      confidence_score: confidenceScore,
      recommended_attention: recommendedAttention,
      keywords,
      location_clues: clues.slice(0, 5),
      missing_information: missing.slice(0, 5),
      language_detected: "en",
      confidence_band: confidenceBand,
      explanation: `MOCK AI: Classified as ${suggestedCategory} (${suggestedUrgency}) based on keywords in report.`,
    };

    const validated = aiStructuredOutputSchema.parse(candidate);

    return {
      ok: true,
      provider: "mock",
      is_mock: true,
      model_id: this.modelId,
      processed_at: processedAt,
      structured: validated,
    };
  }
}
