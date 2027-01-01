import { organizationDeletionConfig } from "./organization-deletion.config";

export interface DeletionRetryPlan {
  attempts: number;
  nextAttemptAt: Date | null;
  permanentlyFailed: boolean;
  delayMs: number | null;
}

export function calculateDeletionRetry(
  currentAttempts: number,
  now = new Date(),
): DeletionRetryPlan {
  const attempts = currentAttempts + 1;

  if (attempts >= organizationDeletionConfig.maxAttempts) {
    return {
      attempts,
      nextAttemptAt: null,
      permanentlyFailed: true,
      delayMs: null,
    };
  }

  const exponentialDelay =
    organizationDeletionConfig.initialRetryDelayMs *
    2 ** Math.min(currentAttempts, 30);

  const cappedDelay = Math.min(
    exponentialDelay,
    organizationDeletionConfig.maxRetryDelayMs,
  );

  // Add up to 20% jitter to avoid synchronized retries.
  const jitter = Math.floor(cappedDelay * Math.random() * 0.2);
  const delayMs = Math.min(
    cappedDelay + jitter,
    organizationDeletionConfig.maxRetryDelayMs,
  );

  return {
    attempts,
    nextAttemptAt: new Date(now.getTime() + delayMs),
    permanentlyFailed: false,
    delayMs,
  };
}
