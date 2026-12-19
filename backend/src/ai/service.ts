import type {
  AiStructuredSuggestion,
  IncidentCategory,
} from "../domain/types.js";

export interface AnalyzeIncidentInput {
  original_text: string;
  reported_category: IncidentCategory;
  zone_name: string;
  event_name: string;
}

export type AiAnalysisAttemptResult =
  | {
      ok: true;
      provider: "bedrock" | "mock";
      is_mock: boolean;
      model_id: string;
      processed_at: string;
      structured: AiStructuredSuggestion;
    }
  | {
      ok: false;
      provider: "bedrock" | "mock";
      is_mock: boolean;
      model_id: string;
      processed_at: string;
      error_message: string;
    };

export interface IncidentAnalysisService {
  analyzeIncident(
    input: AnalyzeIncidentInput
  ): Promise<AiAnalysisAttemptResult>;
}
