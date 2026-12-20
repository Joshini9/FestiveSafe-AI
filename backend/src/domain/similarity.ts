import type {
  IncidentLinkRelationship,
  IncidentRecord,
  RelatedIncidentCandidate,
  ReportRecord,
  ZoneRecord,
} from "./types.js";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "near",
  "of",
  "on",
  "or",
  "that",
  "the",
  "their",
  "there",
  "this",
  "to",
  "was",
  "were",
  "with",
]);

const DEFAULT_TIME_WINDOW_MS = 12 * 60 * 60 * 1000; // 12 hours

export function normalizeTextForSimilarity(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractSignificantKeywords(text: string): string[] {
  const normalized = normalizeTextForSimilarity(text);
  if (!normalized) return [];
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const token of normalized.split(" ")) {
    if (token.length < 3 || STOP_WORDS.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      keywords.push(token);
    }
  }
  return keywords;
}

export interface FindRelatedCandidatesInput {
  targetIncident: IncidentRecord;
  targetText: string;
  eventIncidents: IncidentRecord[];
  reportsById: Map<string, ReportRecord>;
  zonesById: Map<string, ZoneRecord>;
  excludedIncidentIds: Set<string>;
  timeWindowMs?: number;
  limit?: number;
}

/**
 * Computes likely duplicate and related incident candidates within the same event
 * using normalized text overlap, shared keywords, zone, category, and time proximity.
 */
export function findRelatedIncidentCandidates(
  input: FindRelatedCandidatesInput
): RelatedIncidentCandidate[] {
  const {
    targetIncident,
    targetText,
    eventIncidents,
    reportsById,
    zonesById,
    excludedIncidentIds,
    timeWindowMs = DEFAULT_TIME_WINDOW_MS,
    limit = 5,
  } = input;

  const targetNormalized = normalizeTextForSimilarity(targetText);
  const targetKeywords = extractSignificantKeywords(targetText);
  const targetKeywordSet = new Set(targetKeywords);
  const targetTime = Date.parse(targetIncident.created_at);

  const candidates: RelatedIncidentCandidate[] = [];

  for (const other of eventIncidents) {
    if (other.event_id !== targetIncident.event_id) continue;
    if (other.incident_id === targetIncident.incident_id) continue;
    if (excludedIncidentIds.has(other.incident_id)) continue;

    const otherTime = Date.parse(other.created_at);
    const timeDiffMs = Math.abs(targetTime - otherTime);
    if (Number.isFinite(timeDiffMs) && timeDiffMs > timeWindowMs) {
      continue;
    }

    const otherPrimary = reportsById.get(other.primary_report_id);
    const otherText = otherPrimary?.original_text ?? other.summary;
    const otherNormalized = normalizeTextForSimilarity(otherText);
    const otherKeywords = extractSignificantKeywords(otherText);
    const otherKeywordSet = new Set(otherKeywords);

    const sharedKeywords = targetKeywords.filter((kw) =>
      otherKeywordSet.has(kw)
    );
    const unionSize = new Set([...targetKeywordSet, ...otherKeywordSet]).size;
    const jaccard = unionSize > 0 ? sharedKeywords.length / unionSize : 0;

    const sameZone = other.zone_id === targetIncident.zone_id;
    const sameCategory = other.category === targetIncident.category;
    const exactMatch =
      targetNormalized.length > 0 && targetNormalized === otherNormalized;

    let score = jaccard * 0.6;
    const reasons: string[] = [];

    if (exactMatch) {
      score = Math.max(score, 0.78);
      reasons.push("Identical report description");
    }
    if (sameZone) {
      score += 0.2;
      reasons.push("Same zone");
    }
    if (sameCategory) {
      score += 0.15;
      reasons.push("Same category");
    }
    if (sharedKeywords.length > 0) {
      reasons.push(`Shared keywords: ${sharedKeywords.slice(0, 5).join(", ")}`);
    }
    if (Number.isFinite(timeDiffMs) && timeDiffMs <= 60 * 60 * 1000) {
      score += 0.05;
      reasons.push("Reported within 1 hour");
    }

    // Require meaningful signal: either text similarity or same zone + same category
    const hasTextSignal = exactMatch || sharedKeywords.length >= 2 || jaccard >= 0.25;
    if (!hasTextSignal && !(sameZone && sameCategory)) {
      continue;
    }

    const boundedScore = Math.min(1, Number(score.toFixed(2)));
    if (boundedScore < 0.35) continue;

    const suggestedRelationship: IncidentLinkRelationship =
      (exactMatch && sameZone) || (boundedScore >= 0.72 && sameZone)
        ? "DUPLICATE"
        : "RELATED";

    candidates.push({
      incident_id: other.incident_id,
      reference_code: other.reference_code,
      category: other.category,
      priority: other.priority,
      status: other.status,
      zone_id: other.zone_id,
      zone_name: zonesById.get(other.zone_id)?.name ?? other.zone_id,
      summary: other.summary,
      created_at: other.created_at,
      score: boundedScore,
      suggested_relationship: suggestedRelationship,
      reasons,
    });
  }

  return candidates
    .sort((a, b) => b.score - a.score || b.created_at.localeCompare(a.created_at))
    .slice(0, limit);
}
