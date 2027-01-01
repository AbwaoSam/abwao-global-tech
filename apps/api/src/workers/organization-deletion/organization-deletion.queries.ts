import deletionWorkerPrisma from "./organization-deletion.database";
import { organizationDeletionConfig } from "./organization-deletion.config";

export interface DeletionCandidate {
  id: string;
  organizationId: string;
}

export async function findEligibleDeletionCandidates(
  batchSize: number,
): Promise<DeletionCandidate[]> {
  const now = new Date();

  return deletionWorkerPrisma.organizationDeletionRequest.findMany({
    where: {
      status: "GRACE_PERIOD",
      processingAttempts: {
        lt: organizationDeletionConfig.maxAttempts,
      },
      scheduledDeletionAt: {
        lte: now,
      },
      OR: [
        {
          nextAttemptAt: null,
        },
        {
          nextAttemptAt: {
            lte: now,
          },
        },
      ],
    },
    select: {
      id: true,
      organizationId: true,
    },
    orderBy: [
      {
        scheduledDeletionAt: "asc",
      },
      {
        requestedAt: "asc",
      },
    ],
    take: batchSize,
  });
}
