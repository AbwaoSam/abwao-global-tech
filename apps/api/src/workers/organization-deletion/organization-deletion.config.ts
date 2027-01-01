function readPositiveInteger(
  name: string,
  defaultValue: number,
  maximum: number,
): number {
  const value = process.env[name];

  if (!value) {
    return defaultValue;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > maximum) {
    throw new Error(
      `${name} must be a positive integer not exceeding ${maximum}`,
    );
  }

  return parsed;
}

export const organizationDeletionConfig = {
  pollIntervalMs: readPositiveInteger(
    "ORG_DELETION_POLL_INTERVAL_MS",
    30_000,
    300_000,
  ),

  batchSize: readPositiveInteger("ORG_DELETION_BATCH_SIZE", 10, 100),

  maxAttempts: readPositiveInteger("ORG_DELETION_MAX_ATTEMPTS", 10, 100),

  initialRetryDelayMs: readPositiveInteger(
    "ORG_DELETION_INITIAL_RETRY_DELAY_MS",
    60_000,
    3_600_000,
  ),

  maxRetryDelayMs: readPositiveInteger(
    "ORG_DELETION_MAX_RETRY_DELAY_MS",
    86_400_000,
    604_800_000,
  ),
} as const;
