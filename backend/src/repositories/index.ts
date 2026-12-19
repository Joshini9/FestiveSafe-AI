import { DynamoDbRepository } from "./dynamodb-repository.js";
import { LocalFileRepository } from "./local-file-repository.js";
import type { FestiveSafeRepository } from "./repository.js";

let cachedRepository: FestiveSafeRepository | null = null;

export function getRepository(): FestiveSafeRepository {
  if (cachedRepository) {
    return cachedRepository;
  }
  const mode = process.env.PERSISTENCE_MODE === "dynamodb" ? "dynamodb" : "local";
  cachedRepository =
    mode === "dynamodb" ? new DynamoDbRepository() : new LocalFileRepository();
  return cachedRepository;
}

export function resetRepositoryForTests(): void {
  cachedRepository = null;
}

export type { FestiveSafeRepository } from "./repository.js";
