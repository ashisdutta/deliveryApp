import "dotenv/config";

/**
 * Returns the JWT signing/verification secret from environment variables.
 * Throws explicitly if missing so auth never falls back to a weak default.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error("JWT_SECRET environment variable is required");
  }
  return secret;
}

