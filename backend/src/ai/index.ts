import { BedrockIncidentAnalysisService } from "./bedrock-service.js";
import { LocalMockIncidentAnalysisService } from "./mock-service.js";
import type { IncidentAnalysisService } from "./service.js";

let overrideService: IncidentAnalysisService | null = null;

export function getAnalysisService(): IncidentAnalysisService {
  if (overrideService) {
    return overrideService;
  }
  const useBedrock =
    process.env.BEDROCK_ENABLED === "true" &&
    process.env.PERSISTENCE_MODE === "dynamodb";
  return useBedrock
    ? new BedrockIncidentAnalysisService()
    : new LocalMockIncidentAnalysisService();
}

export function setAnalysisServiceForTests(
  service: IncidentAnalysisService | null
): void {
  overrideService = service;
}

export type {
  AiAnalysisAttemptResult,
  AnalyzeIncidentInput,
  IncidentAnalysisService,
} from "./service.js";
