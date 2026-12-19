/**
 * Parses and clamps pagination query parameters.
 */
export function parsePagination(
  pageRaw: unknown,
  limitRaw: unknown,
  defaultLimit = 20,
  maxLimit = 100
): { page: number; limit: number; skip: number } {
  const parsedPage = Number(pageRaw);
  const parsedLimit = Number(limitRaw);

  const page =
    Number.isFinite(parsedPage) && parsedPage >= 1
      ? Math.floor(parsedPage)
      : 1;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(maxLimit, Math.floor(parsedLimit))
      : defaultLimit;

  return { page, limit, skip: (page - 1) * limit };
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses startDate/endDate strings into UTC Date bounds using Asia/Kolkata (+05:30).
 * Accepts YYYY-MM-DD or full ISO timestamps.
 */
export function parseKolkataDateRange(
  startRaw?: string,
  endRaw?: string
): { start?: Date; end?: Date; error?: string } {
  let start: Date | undefined;
  let end: Date | undefined;

  if (startRaw) {
    const trimmed = startRaw.trim();
    const parsed = DATE_ONLY_RE.test(trimmed)
      ? new Date(`${trimmed}T00:00:00.000+05:30`)
      : new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return { error: "Invalid startDate format. Use YYYY-MM-DD or ISO-8601." };
    }
    start = parsed;
  }

  if (endRaw) {
    const trimmed = endRaw.trim();
    const parsed = DATE_ONLY_RE.test(trimmed)
      ? new Date(`${trimmed}T23:59:59.999+05:30`)
      : new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return { error: "Invalid endDate format. Use YYYY-MM-DD or ISO-8601." };
    }
    end = parsed;
  }

  if (start && end && start > end) {
    return { error: "startDate must be before or equal to endDate." };
  }

  return {
    ...(start !== undefined && { start }),
    ...(end !== undefined && { end }),
  };
}

/**
 * Returns the start of "N days ago" in Asia/Kolkata (+05:30).
 */
export function getKolkataDaysAgoStart(days: number): Date {
  const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  nowIst.setUTCDate(nowIst.getUTCDate() - days);
  const yyyy = nowIst.getUTCFullYear();
  const mm = String(nowIst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(nowIst.getUTCDate()).padStart(2, "0");
  return new Date(`${yyyy}-${mm}-${dd}T00:00:00.000+05:30`);
}
