import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";

type TransactionClient = Prisma.TransactionClient;

const FREE_ORGANIZATION_LIMIT = 2;

/**
 * Returns the effective organization ownership capacity for a user.
 *
 * This currently provides the free-tier limit. A future entitlement
 * integration can supply additional capacity from confirmed purchases.
 */
export const getOrganizationOwnershipLimit = async (
  _tx: TransactionClient,
  _userId: string,
): Promise<number> => {
  return FREE_ORGANIZATION_LIMIT;
};

/**
 * Ensures that a user has capacity to own one additional organization.
 *
 * Archived organizations count because their OWNER memberships remain active.
 * The caller must hold the membership mutation lock and the relevant user row
 * lock before invoking this function.
 */
export const assertOrganizationOwnershipCapacity = async (
  tx: TransactionClient,
  userId: string,
): Promise<void> => {
  const ownershipLimit = await getOrganizationOwnershipLimit(tx, userId);

  const ownedOrganizationCount = await tx.membership.count({
    where: {
      userId,
      role: "OWNER",
    },
  });

  if (ownedOrganizationCount >= ownershipLimit) {
    throw new AppError(
      "You have reached your organization ownership limit. Purchase additional organization capacity before accepting ownership.",
      403,
    );
  }
};
