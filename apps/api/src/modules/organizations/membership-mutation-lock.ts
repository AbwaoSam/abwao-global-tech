import type { Prisma } from "../../generated/prisma/client";

/**
 * Serializes all organization membership mutations across the database.
 *
 * The same advisory-lock key is used by the PostgreSQL statement-level
 * Membership trigger. Keep both implementations synchronized.
 *
 * Lock order:
 * 1. Membership mutation advisory lock
 * 2. Organization row
 * 3. User rows (sorted)
 * 4. Membership rows (sorted)
 */
export async function acquireMembershipMutationLock(
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(741852, 7)
  `;
}
