import { createHash, randomBytes } from "crypto";

const DEFAULT_DEV_SALT = "festivesafe-local-dev-reference-salt";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function getReferenceSalt(): string {
  return process.env.REFERENCE_HASH_SALT || DEFAULT_DEV_SALT;
}

export function generateReferenceCode(): string {
  const bytes = randomBytes(8);
  let chars = "";
  for (let i = 0; i < 8; i++) {
    chars += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `FS-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function normalizeReferenceCode(code: string): string {
  return code.trim().toUpperCase();
}

export function hashReferenceCode(code: string): string {
  const normalized = normalizeReferenceCode(code);
  return createHash("sha256")
    .update(`${normalized}:${getReferenceSalt()}`)
    .digest("hex");
}
