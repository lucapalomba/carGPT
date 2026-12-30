/**
 * Parses the comma-separated `ALLOWED_ORIGINS` value into trimmed, non-empty origins.
 * @param {string | undefined} raw Raw environment value (defaults to `process.env.ALLOWED_ORIGINS`).
 * @returns {string[]} List of allowed origins.
 */
export const parseAllowedOrigins = (raw: string | undefined = process.env.ALLOWED_ORIGINS): string[] =>
  raw
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean) ?? [];
