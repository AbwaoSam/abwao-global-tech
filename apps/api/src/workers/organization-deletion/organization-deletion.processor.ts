import logger from "../../config/logger";

import deletionWorkerPrisma from "./organization-deletion.database";
import {
  issueOrganizationDeletionCertificate,
  type DeletedDataSummary,
} from "./organization-deletion.certificate";
import { calculateDeletionRetry } from "./organization-deletion.retry";

interface DeletionCandidate {
  id: string;
  organizationId: string;
}

export type DeletionProcessingResult =
  | { status: "COMPLETED"; requestId: string }
  | { status: "SKIPPED"; requestId: string; reason: string }
  | { status: "BUSY"; requestId: string };

async function processDeletionCandidate(
  candidate: DeletionCandidate,
): Promise<DeletionProcessingResult> {
  return deletionWorkerPrisma.$transaction(
    async (tx) => {
      // Preserve the established organization mutation lock order.
      const lockResult = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(741852, 7) AS locked
      `;

      if (!lockResult[0]?.locked) {
        return {
          status: "BUSY",
          requestId: candidate.id,
        };
      }

      // Lock organization before locking its deletion request.
      const organizationRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Organization"
        WHERE "id" = ${candidate.organizationId}
        FOR UPDATE
      `;

      if (organizationRows.length === 0) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "Organization no longer exists",
        };
      }

      const requestRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "OrganizationDeletionRequest"
        WHERE "id" = ${candidate.id}
        FOR UPDATE
      `;

      if (requestRows.length === 0) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "Deletion request no longer exists",
        };
      }

      const now = new Date();

      const [organization, request] = await Promise.all([
        tx.organization.findUnique({
          where: { id: candidate.organizationId },
          select: {
            id: true,
            name: true,
            createdAt: true,
            deletedAt: true,
            terminatedAt: true,
          },
        }),

        tx.organizationDeletionRequest.findUnique({
          where: { id: candidate.id },
        }),
      ]);

      if (!organization || !request) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "Deletion records are no longer available",
        };
      }

      // Revalidate eligibility after obtaining both locks.
      if (
        request.organizationId !== organization.id ||
        request.status !== "GRACE_PERIOD" ||
        !request.scheduledDeletionAt ||
        request.scheduledDeletionAt > now ||
        (request.nextAttemptAt && request.nextAttemptAt > now)
      ) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "Deletion request is no longer eligible",
        };
      }

      if (organization.deletedAt) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "Organization is already tombstoned",
        };
      }

      if (organization.terminatedAt) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "Terminated organizations require separate governance review",
        };
      }

      // Protect the platform operator organization.
      const platformConfiguration = await tx.platformConfiguration.findFirst({
        where: {
          operatorOrganizationId: organization.id,
        },
        select: { id: true },
      });

      if (platformConfiguration) {
        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "AGTE Official is protected from organization deletion",
        };
      }

      // Active legal holds block deletion indefinitely.
      const activeLegalHold = await tx.organizationLegalHold.findFirst({
        where: {
          organizationId: organization.id,
          status: "ACTIVE",
        },
        select: { id: true },
      });

      if (activeLegalHold) {
        logger.warn(
          {
            requestId: request.id,
            organizationId: organization.id,
            legalHoldId: activeLegalHold.id,
          },
          "Organization deletion blocked by an active legal hold",
        );

        return {
          status: "SKIPPED",
          requestId: candidate.id,
          reason: "An active legal hold prevents permanent deletion",
        };
      }

      // Capture counts before removing operational records.
      const [membershipsDeleted, invitationsDeleted] = await Promise.all([
        tx.membership.count({
          where: { organizationId: organization.id },
        }),
        tx.organizationInvitation.count({
          where: { organizationId: organization.id },
        }),
      ]);

      await tx.membership.deleteMany({
        where: { organizationId: organization.id },
      });

      await tx.organizationInvitation.deleteMany({
        where: { organizationId: organization.id },
      });

      // Preserve governance and historical records.
      const deletedDataSummary: DeletedDataSummary = {
        membershipsDeleted,
        invitationsDeleted,
        deletedOperationalData: {
          memberships: membershipsDeleted,
          invitations: invitationsDeleted,
        },
        retainedRecords: [
          "OrganizationDeletionRequest",
          "OrganizationDeletionCertificate",
          "OrganizationEnforcementCase",
          "OrganizationEnforcementEvent",
          "OrganizationTerminationProposal",
          "OrganizationLegalHold",
          "OrganizationLegalHoldEvent",
          "MembershipHistory",
          "OrganizationAuditLog",
        ],
        organizationRecordRetainedAsTombstone: true,
      };

      // Anonymize rather than physically delete the organization.
      await tx.organization.update({
        where: { id: organization.id },
        data: {
          name: `Deleted organization ${organization.id}`,
          description: null,
          archivedAt: now,
          deletedAt: now,
        },
      });

      // Issue the permanent certificate using the original snapshot.
      await issueOrganizationDeletionCertificate(
        tx,
        {
          id: organization.id,
          name: organization.name,
          createdAt: organization.createdAt,
        },
        {
          id: request.id,
          requestedAt: request.requestedAt,
          confirmedAt: request.confirmedAt,
          scheduledDeletionAt: request.scheduledDeletionAt,
        },
        now,
        deletedDataSummary,
      );

      // Complete the request in the same transaction.
      await tx.organizationDeletionRequest.update({
        where: { id: request.id },
        data: {
          status: "COMPLETED",
          completedAt: now,
          lastAttemptAt: now,
          processingAttempts: {
            increment: 1,
          },
          nextAttemptAt: null,
          lastErrorAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
        },
      });

      return {
        status: "COMPLETED",
        requestId: request.id,
      };
    },
    {
      maxWait: 10_000,
      timeout: 60_000,
    },
  );
}

function getSafeErrorDetails(error: unknown): {
  code: string;
  message: string;
} {
  if (error instanceof Error) {
    const possibleCode = (error as Error & { code?: unknown }).code;

    const code =
      typeof possibleCode === "string"
        ? possibleCode.slice(0, 100)
        : error.name.slice(0, 100);

    // Avoid persisting connection strings, credentials, or multiline data.
    const message = error.message
      .replace(/(postgres(?:ql)?:\/\/)[^\s]+/gi, "$1[REDACTED]")
      .replace(/password\s*[:=]\s*\S+/gi, "password=[REDACTED]")
      .replace(/[\r\n\t]+/g, " ")
      .slice(0, 1000);

    return {
      code,
      message: message || "Unknown deletion processing error",
    };
  }

  return {
    code: "UNKNOWN_ERROR",
    message: "An unknown error occurred during organization deletion",
  };
}

async function recordDeletionFailure(
  candidate: DeletionCandidate,
  error: unknown,
): Promise<void> {
  await deletionWorkerPrisma.$transaction(
    async (tx) => {
      // Failure tracking must follow the same lock order as deletion.
      const lockResult = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(741852, 7) AS locked
      `;

      if (!lockResult[0]?.locked) {
        logger.warn(
          { requestId: candidate.id },
          "Could not record deletion failure because the mutation lock is busy",
        );
        return;
      }

      const organizationRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "Organization"
        WHERE "id" = ${candidate.organizationId}
        FOR UPDATE
      `;

      if (organizationRows.length === 0) {
        return;
      }

      const requestRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "OrganizationDeletionRequest"
        WHERE "id" = ${candidate.id}
        FOR UPDATE
      `;

      if (requestRows.length === 0) {
        return;
      }

      const request = await tx.organizationDeletionRequest.findUnique({
        where: { id: candidate.id },
        select: {
          id: true,
          organizationId: true,
          status: true,
          processingAttempts: true,
        },
      });

      // Do not overwrite a request that changed while the failed
      // transaction was being rolled back.
      if (
        !request ||
        request.organizationId !== candidate.organizationId ||
        request.status !== "GRACE_PERIOD"
      ) {
        return;
      }

      const now = new Date();
      const retryPlan = calculateDeletionRetry(request.processingAttempts, now);
      const errorDetails = getSafeErrorDetails(error);

      await tx.organizationDeletionRequest.update({
        where: { id: request.id },
        data: {
          processingAttempts: retryPlan.attempts,
          lastAttemptAt: now,
          lastErrorAt: now,
          lastErrorCode: errorDetails.code,
          lastErrorMessage: errorDetails.message,
          nextAttemptAt: retryPlan.nextAttemptAt,
        },
      });

      if (retryPlan.permanentlyFailed) {
        logger.error(
          {
            requestId: request.id,
            attempts: retryPlan.attempts,
            errorCode: errorDetails.code,
          },
          "Organization deletion exhausted its automatic retry attempts",
        );
      } else {
        logger.warn(
          {
            requestId: request.id,
            attempts: retryPlan.attempts,
            nextAttemptAt: retryPlan.nextAttemptAt,
            retryDelayMs: retryPlan.delayMs,
            errorCode: errorDetails.code,
          },
          "Organization deletion failure recorded; retry scheduled",
        );
      }
    },
    {
      maxWait: 10_000,
      timeout: 15_000,
    },
  );
}

export async function processOrganizationDeletion(
  candidate: DeletionCandidate,
): Promise<DeletionProcessingResult> {
  try {
    const result = await processDeletionCandidate(candidate);

    if (result.status === "COMPLETED") {
      logger.info(
        { requestId: result.requestId },
        "Organization deletion completed successfully",
      );
    }

    return result;
  } catch (error) {
    logger.error(
      {
        requestId: candidate.id,
        organizationId: candidate.organizationId,
        error,
      },
      "Organization deletion transaction failed",
    );

    try {
      await recordDeletionFailure(candidate, error);
    } catch (trackingError) {
      logger.error(
        {
          requestId: candidate.id,
          organizationId: candidate.organizationId,
          originalError: error,
          trackingError,
        },
        "Failed to persist organization deletion failure details",
      );
    }

    throw error;
  }
}
