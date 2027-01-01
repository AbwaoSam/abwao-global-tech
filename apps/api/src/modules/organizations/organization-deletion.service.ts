import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import { createOrganizationAuditLog } from "../audit/audit.service";
import { AUDIT_EVENTS } from "../audit/audit-events";
import { acquireMembershipMutationLock } from "./membership-mutation-lock";
import type {
  ConfirmOrganizationDeletionInput,
  GenerateOrganizationDeletionPhraseInput,
} from "./organization-deletion.schema";

const CONFIRMATION_PHRASE_TTL_MS = 10 * 60 * 1000;

const generateConfirmationPhrase = (): string =>
  randomBytes(16).toString("hex").toUpperCase();

const hashConfirmationPhrase = (phrase: string): string =>
  createHash("sha256").update(phrase, "utf8").digest("hex");

export const generateOrganizationDeletionPhrase = async (
  organizationId: string,
  actorUserId: string,
  data: GenerateOrganizationDeletionPhraseInput,
) => {
  // Verify the password before acquiring database locks.
  const initialUser = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: {
      password: true,
      isActive: true,
    },
  });

  if (!initialUser || !initialUser.isActive) {
    throw new AppError("Your account is inactive or unavailable", 403);
  }

  const passwordMatches = await bcrypt.compare(
    data.password,
    initialUser.password,
  );

  if (!passwordMatches) {
    throw new AppError("Invalid password", 401);
  }

  const confirmationPhrase = generateConfirmationPhrase();
  const confirmationPhraseHash = hashConfirmationPhrase(confirmationPhrase);
  const confirmationExpiresAt = new Date(
    Date.now() + CONFIRMATION_PHRASE_TTL_MS,
  );

  const result = await prisma.$transaction(async (tx) => {
    // Preserve the established membership mutation lock order.
    await acquireMembershipMutationLock(tx);

    const lockedOrganizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${organizationId}
      FOR UPDATE
    `;

    if (lockedOrganizations.length === 0) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        terminatedAt: true,
        deletedAt: true,
      },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.deletedAt) {
      throw new AppError("This organization has already been deleted", 409);
    }

    if (organization.terminatedAt) {
      throw new AppError(
        "This organization has been permanently terminated",
        409,
      );
    }

    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organizationId) {
      throw new AppError(
        "AGTE Official cannot be deleted through organization owner actions",
        403,
      );
    }

    // Lock the acting user's row before checking their current credentials.
    const lockedUsers = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${actorUserId}
      FOR UPDATE
    `;

    if (lockedUsers.length === 0) {
      throw new AppError("Your account is not authorized", 403);
    }

    const currentUser = await tx.user.findUnique({
      where: { id: actorUserId },
      select: {
        password: true,
        firstName: true,
        lastName: true,
        isActive: true,
      },
    });

    if (!currentUser || !currentUser.isActive) {
      throw new AppError("Your account must be active", 403);
    }

    // Reject if the password changed after the initial verification.
    if (currentUser.password !== initialUser.password) {
      throw new AppError(
        "Your password changed during this operation. Please try again.",
        409,
      );
    }

    await tx.$queryRaw`
      SELECT "id"
      FROM "Membership"
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${actorUserId}
      FOR UPDATE
    `;

    const membership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: actorUserId,
          organizationId,
        },
      },
      select: {
        role: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
            isActive: true,
          },
        },
      },
    });

    if (!membership || membership.role !== "OWNER") {
      throw new AppError(
        "Only the organization owner can request deletion",
        403,
      );
    }

    if (!membership.user.isActive) {
      throw new AppError("Your account must be active", 403);
    }

    const activeRequest = await tx.organizationDeletionRequest.findFirst({
      where: {
        organizationId,
        status: {
          in: ["PENDING_CONFIRMATION", "GRACE_PERIOD"],
        },
      },
      orderBy: {
        requestedAt: "desc",
      },
    });

    if (activeRequest?.status === "GRACE_PERIOD") {
      throw new AppError(
        "This organization is already within its deletion grace period",
        409,
      );
    }

    if (
      activeRequest?.status === "PENDING_CONFIRMATION" &&
      activeRequest.requestedByUserId !== actorUserId
    ) {
      throw new AppError(
        "An existing deletion request must be resolved before another owner can initiate deletion",
        409,
      );
    }

    let requestId: string;

    if (activeRequest) {
      // Reissue the phrase without creating another request.
      const updatedRequest = await tx.organizationDeletionRequest.update({
        where: { id: activeRequest.id },
        data: {
          confirmationPhraseHash,
          confirmationExpiresAt,
          confirmationUsedAt: null,
          updatedAt: new Date(),
        },
        select: { id: true },
      });

      requestId = updatedRequest.id;
    } else {
      const newRequest = await tx.organizationDeletionRequest.create({
        data: {
          organizationId,
          requestedByUserId: actorUserId,
          status: "PENDING_CONFIRMATION",
          confirmationPhraseHash,
          confirmationExpiresAt,
        },
        select: { id: true },
      });

      requestId = newRequest.id;

      // Revoke all pending invitations when deletion is initiated.
      // Expired invitations retain EXPIRED status rather than REVOKED.
      await tx.$executeRaw`
        WITH database_time AS MATERIALIZED (
          SELECT clock_timestamp() AS "now"
        )
        UPDATE "OrganizationInvitation" AS invitation
        SET
          "status" = CASE
            WHEN invitation."expiresAt" <= database_time."now"
              THEN 'EXPIRED'::"InvitationStatus"
            ELSE 'REVOKED'::"InvitationStatus"
          END,
          "revokedAt" = CASE
            WHEN invitation."expiresAt" > database_time."now"
              THEN database_time."now"
            ELSE NULL
          END
        FROM database_time
        WHERE invitation."organizationId" = ${organizationId}
          AND invitation."status" = 'PENDING'
      `;

      await createOrganizationAuditLog(tx, {
        organizationId,
        actorUserId,
        actorNameSnapshot: `${membership.user.firstName} ${membership.user.lastName}`,
        eventType: AUDIT_EVENTS.ORGANIZATION_DELETION_REQUESTED,
        details: {
          deletionRequestId: requestId,
          status: "PENDING_CONFIRMATION",
        },
      });
    }

    return {
      deletionRequestId: requestId,
      status: "PENDING_CONFIRMATION" as const,
      confirmationExpiresAt,
    };
  });

  // The plaintext phrase is returned only to the authenticated caller.
  return {
    ...result,
    confirmationPhrase,
  };
};

export const confirmOrganizationDeletion = async (
  organizationId: string,
  actorUserId: string,
  data: ConfirmOrganizationDeletionInput,
) => {
  const confirmationPhraseHash = hashConfirmationPhrase(
    data.confirmationPhrase,
  );

  return prisma.$transaction(async (tx) => {
    await acquireMembershipMutationLock(tx);

    const organizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${organizationId}
      FOR UPDATE
    `;

    if (organizations.length === 0) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        deletedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization || organization.deletedAt) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.terminatedAt) {
      throw new AppError(
        "This organization has been permanently terminated",
        409,
      );
    }

    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organizationId) {
      throw new AppError(
        "AGTE Official cannot be deleted through organization owner actions",
        403,
      );
    }

    const users = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${actorUserId}
      FOR UPDATE
    `;

    if (users.length === 0) {
      throw new AppError("Your account is not authorized", 403);
    }

    await tx.$queryRaw`
      SELECT "id"
      FROM "Membership"
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${actorUserId}
      FOR UPDATE
    `;

    const membership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: actorUserId,
          organizationId,
        },
      },
      select: {
        role: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
            isActive: true,
          },
        },
      },
    });

    if (!membership || membership.role !== "OWNER") {
      throw new AppError(
        "Only the organization owner can confirm deletion",
        403,
      );
    }

    if (!membership.user.isActive) {
      throw new AppError("Your account must be active", 403);
    }

    const now = new Date();

    const activeRequest = await tx.organizationDeletionRequest.findFirst({
      where: {
        organizationId,
        requestedByUserId: actorUserId,
        status: "PENDING_CONFIRMATION",
      },
      select: {
        id: true,
        confirmationPhraseHash: true,
        confirmationExpiresAt: true,
        confirmationUsedAt: true,
      },
    });

    if (
      !activeRequest ||
      !activeRequest.confirmationPhraseHash ||
      !activeRequest.confirmationExpiresAt ||
      activeRequest.confirmationUsedAt ||
      activeRequest.confirmationExpiresAt <= now
    ) {
      throw new AppError(
        "The confirmation phrase is invalid, expired, or already used",
        400,
      );
    }

    if (activeRequest.confirmationPhraseHash !== confirmationPhraseHash) {
      throw new AppError("Invalid confirmation phrase", 400);
    }

    const scheduledDeletionAt = new Date(
      now.getTime() + 30 * 24 * 60 * 60 * 1000,
    );

    // Compare-and-set ensures the phrase can only be consumed once.
    const updated = await tx.organizationDeletionRequest.updateMany({
      where: {
        id: activeRequest.id,
        organizationId,
        requestedByUserId: actorUserId,
        status: "PENDING_CONFIRMATION",
        confirmationPhraseHash,
        confirmationUsedAt: null,
        confirmationExpiresAt: {
          gt: now,
        },
      },
      data: {
        confirmationUsedAt: now,
        confirmationPhraseHash: null,
        confirmationExpiresAt: null,
        status: "GRACE_PERIOD",
        confirmedAt: now,
        scheduledDeletionAt,
        updatedAt: now,
      },
    });

    if (updated.count !== 1) {
      throw new AppError(
        "The confirmation phrase is invalid, expired, or already used",
        409,
      );
    }

    return {
      deletionRequestId: activeRequest.id,
      status: "GRACE_PERIOD" as const,
      confirmedAt: now,
      scheduledDeletionAt,
    };
  });
};

export const cancelOrganizationDeletion = async (
  organizationId: string,
  actorUserId: string,
) => {
  return prisma.$transaction(async (tx) => {
    await acquireMembershipMutationLock(tx);

    const organizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${organizationId}
      FOR UPDATE
    `;

    if (organizations.length === 0) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        deletedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization || organization.deletedAt) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.terminatedAt) {
      throw new AppError(
        "A permanently terminated organization cannot cancel its deletion through owner actions",
        409,
      );
    }

    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organizationId) {
      throw new AppError(
        "AGTE Official cannot be deleted through organization owner actions",
        403,
      );
    }

    const users = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${actorUserId}
      FOR UPDATE
    `;

    if (users.length === 0) {
      throw new AppError("Your account is not authorized", 403);
    }

    await tx.$queryRaw`
      SELECT "id"
      FROM "Membership"
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${actorUserId}
      FOR UPDATE
    `;

    const membership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: actorUserId,
          organizationId,
        },
      },
      select: {
        role: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
            isActive: true,
          },
        },
      },
    });

    if (!membership || membership.role !== "OWNER") {
      throw new AppError(
        "Only the organization owner can cancel deletion",
        403,
      );
    }

    if (!membership.user.isActive) {
      throw new AppError("Your account must be active", 403);
    }

    const now = new Date();
    const cancellationReason = "Cancelled by organization owner";

    const cancelled = await tx.organizationDeletionRequest.updateMany({
      where: {
        organizationId,
        requestedByUserId: actorUserId,
        status: "GRACE_PERIOD",
      },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledByUserId: actorUserId,
        cancellationReason,
        confirmationPhraseHash: null,
        confirmationExpiresAt: null,
        updatedAt: now,
      },
    });

    if (cancelled.count !== 1) {
      throw new AppError(
        "No active deletion grace period was found for this organization",
        409,
      );
    }

    await createOrganizationAuditLog(tx, {
      organizationId,
      actorUserId,
      actorNameSnapshot: `${membership.user.firstName} ${membership.user.lastName}`,
      eventType: AUDIT_EVENTS.ORGANIZATION_DELETION_CANCELLED,
      details: {
        reason: cancellationReason,
        cancelledRequestCount: cancelled.count,
      },
    });

    return {
      organizationId,
      status: "CANCELLED" as const,
      cancelledAt: now,
    };
  });
};
