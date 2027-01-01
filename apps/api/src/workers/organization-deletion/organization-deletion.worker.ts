import logger from "../../config/logger";

import deletionWorkerPrisma from "./organization-deletion.database";
import { organizationDeletionConfig } from "./organization-deletion.config";
import { findEligibleDeletionCandidates } from "./organization-deletion.queries";
import { processOrganizationDeletion } from "./organization-deletion.processor";

let stopping = false;
let running = false;
let wakeSleep: (() => void) | null = null;

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      wakeSleep = null;
      resolve();
    }, milliseconds);

    wakeSleep = () => {
      clearTimeout(timer);
      wakeSleep = null;
      resolve();
    };
  });
}

async function processBatch(): Promise<void> {
  const candidates = await findEligibleDeletionCandidates(
    organizationDeletionConfig.batchSize,
  );

  if (candidates.length === 0) {
    return;
  }

  logger.info(
    { candidateCount: candidates.length },
    "Processing organization deletion batch",
  );

  for (const candidate of candidates) {
    if (stopping) {
      break;
    }

    try {
      const result = await processOrganizationDeletion(candidate);

      if (result.status === "BUSY") {
        logger.debug(
          { requestId: candidate.id },
          "Organization deletion deferred because the mutation lock is busy",
        );
      } else if (result.status === "SKIPPED") {
        logger.warn(
          { requestId: candidate.id, reason: result.reason },
          "Organization deletion candidate skipped",
        );
      }
    } catch (error) {
      logger.error(
        {
          requestId: candidate.id,
          organizationId: candidate.organizationId,
          error,
        },
        "Organization deletion candidate failed",
      );
    }
  }
}

export async function runOrganizationDeletionWorker(): Promise<void> {
  if (running) {
    throw new Error("Organization deletion worker is already running");
  }

  if (stopping) {
    throw new Error("Organization deletion worker has already been stopped");
  }

  running = true;

  logger.info(
    {
      pollIntervalMs: organizationDeletionConfig.pollIntervalMs,
      batchSize: organizationDeletionConfig.batchSize,
      maxAttempts: organizationDeletionConfig.maxAttempts,
    },
    "Organization deletion worker started",
  );

  try {
    while (!stopping) {
      const cycleStartedAt = Date.now();

      try {
        await processBatch();
      } catch (error) {
        logger.error({ error }, "Organization deletion polling cycle failed");
      }

      if (stopping) {
        break;
      }

      const elapsed = Date.now() - cycleStartedAt;
      const remainingDelay = Math.max(
        0,
        organizationDeletionConfig.pollIntervalMs - elapsed,
      );

      if (remainingDelay > 0) {
        await sleep(remainingDelay);
      }
    }
  } finally {
    running = false;
    wakeSleep?.();

    try {
      await deletionWorkerPrisma.$disconnect();
    } finally {
      logger.info("Organization deletion worker stopped");
    }
  }
}

export function stopOrganizationDeletionWorker(): void {
  if (stopping) {
    return;
  }

  stopping = true;
  wakeSleep?.();

  logger.info(
    "Organization deletion worker is stopping after the current operation",
  );
}
