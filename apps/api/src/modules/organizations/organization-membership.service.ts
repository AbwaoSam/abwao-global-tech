import prisma from "../../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";
import type { ChangeMembershipRoleInput } from "./organization-membership.schema";
import { createOrganizationAuditLog } from "../audit/audit.service";
import { AUDIT_EVENTS } from "../audit/audit-events";
import { acquireMembershipMutationLock } from "./membership-mutation-lock";
import { assertOrganizationOwnershipCapacity } from "./organization-capacity.service";

type TransactionClient = Prisma.TransactionClient;

const lockOrganization = async (
  tx: TransactionClient,
  organizationId: string,
): Promise<boolean> => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "Organization"
    WHERE "id" = ${organizationId}
    FOR UPDATE
  `;

  return rows.length === 1;
};

const assertNoActiveOrganizationDeletion = async (
  tx: TransactionClient,
  organizationId: string,
): Promise<void> => {
  const activeDeletionRequest = await tx.organizationDeletionRequest.findFirst({
    where: {
      organizationId,
      status: {
        in: ["PENDING_CONFIRMATION", "GRACE_PERIOD"],
      },
    },
    select: { id: true },
  });

  if (activeDeletionRequest) {
    throw new AppError(
      "Membership operations are unavailable while an organization deletion request is active.",
      409,
    );
  }
};

const lockUsers = async (
  tx: TransactionClient,
  userIds: string[],
): Promise<Set<string>> => {
  const uniqueIds = [...new Set(userIds)].sort();
  const lockedIds = new Set<string>();

  for (const userId of uniqueIds) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${userId}
      FOR UPDATE
    `;

    if (rows.length === 1) {
      lockedIds.add(userId);
    }
  }

  return lockedIds;
};

const lockMemberships = async (
  tx: TransactionClient,
  organizationId: string,
  userIds: string[],
): Promise<void> => {
  const uniqueIds = [...new Set(userIds)].sort();

  for (const userId of uniqueIds) {
    await tx.$queryRaw`
      SELECT "id"
      FROM "Membership"
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${userId}
      FOR UPDATE
    `;
  }
};

export const changeOrganizationMemberRole = async (
  organizationId: string,
  actorUserId: string,
  targetUserId: string,
  data: ChangeMembershipRoleInput,
) => {
  return prisma.$transaction(async (tx) => {
    // Serialize membership mutations before acquiring row locks.
    await acquireMembershipMutationLock(tx);

    const organizationLocked = await lockOrganization(tx, organizationId);

    if (!organizationLocked) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        archivedAt: true,
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.terminatedAt) {
      throw new AppError(
        "This organization has been permanently terminated.",
        409,
      );
    }

    await assertNoActiveOrganizationDeletion(tx, organizationId);

    if (organization.archivedAt || organization.suspendedAt) {
      throw new AppError(
        "Membership management is unavailable for archived or suspended organizations",
        403,
      );
    }

    if (actorUserId === targetUserId) {
      throw new AppError("You cannot change your own membership role", 403);
    }

    const lockedUserIds = await lockUsers(tx, [actorUserId, targetUserId]);

    if (!lockedUserIds.has(actorUserId)) {
      throw new AppError(
        "You are not authorized to manage this organization's members",
        403,
      );
    }

    if (!lockedUserIds.has(targetUserId)) {
      throw new AppError("Organization member not found", 404);
    }

    await lockMemberships(tx, organizationId, [actorUserId, targetUserId]);

    const actorMembership = await tx.membership.findUnique({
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

    if (!actorMembership || !actorMembership.user.isActive) {
      throw new AppError(
        "You are not authorized to manage this organization's members",
        403,
      );
    }

    const targetMembership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
      select: {
        id: true,
        role: true,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            isActive: true,
          },
        },
      },
    });

    if (!targetMembership) {
      throw new AppError("Organization member not found", 404);
    }

    if (!targetMembership.user.isActive) {
      throw new AppError("Cannot change the role of an inactive user", 403);
    }

    if (targetMembership.role === "OWNER") {
      throw new AppError(
        "Ownership can only be changed through ownership transfer",
        403,
      );
    }

    const canChangeRole =
      actorMembership.role === "OWNER" ||
      (actorMembership.role === "ADMIN" &&
        targetMembership.role === "MEMBER" &&
        data.role === "ADMIN");

    if (!canChangeRole) {
      throw new AppError(
        "You are not authorized to change this member's role",
        403,
      );
    }

    if (targetMembership.role === data.role) {
      throw new AppError("The member already has this role", 409);
    }

    const updatedMembership = await tx.membership.update({
      where: { id: targetMembership.id },
      data: { role: data.role },
      select: {
        id: true,
        userId: true,
        organizationId: true,
        role: true,
        createdAt: true,
      },
    });

    await createOrganizationAuditLog(tx, {
      organizationId,
      actorUserId,
      actorNameSnapshot: `${actorMembership.user.firstName} ${actorMembership.user.lastName}`,
      subjectUserId: targetUserId,
      subjectFirstNameSnapshot: targetMembership.user.firstName,
      subjectLastNameSnapshot: targetMembership.user.lastName,
      eventType: AUDIT_EVENTS.MEMBER_ROLE_CHANGED,
      previousRole: targetMembership.role,
      newRole: data.role,
    });

    return updatedMembership;
  });
};

type MembershipTerminationMode = "REMOVED" | "VOLUNTARY_LEAVE";

const terminateOrganizationMembership = async (
  organizationId: string,
  actorUserId: string,
  targetUserId: string,
  mode: MembershipTerminationMode,
) => {
  return prisma.$transaction(async (tx) => {
    // Follow the established lock order:
    // Membership mutex -> Organization -> Users -> Memberships.
    await acquireMembershipMutationLock(tx);

    const organizationLocked = await lockOrganization(tx, organizationId);

    if (!organizationLocked) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        archivedAt: true,
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.terminatedAt) {
      throw new AppError(
        "This organization has been permanently terminated.",
        409,
      );
    }

    await assertNoActiveOrganizationDeletion(tx, organizationId);

    if (organization.archivedAt || organization.suspendedAt) {
      throw new AppError(
        "Membership management is unavailable for archived or suspended organizations",
        403,
      );
    }

    if (mode === "REMOVED" && actorUserId === targetUserId) {
      throw new AppError(
        "You cannot remove yourself. Use the leave organization operation instead",
        403,
      );
    }

    const lockedUserIds = await lockUsers(tx, [actorUserId, targetUserId]);

    if (!lockedUserIds.has(actorUserId)) {
      throw new AppError(
        "You are not authorized to manage this organization's members",
        403,
      );
    }

    if (!lockedUserIds.has(targetUserId)) {
      throw new AppError("Organization member not found", 404);
    }

    await lockMemberships(tx, organizationId, [actorUserId, targetUserId]);

    const actorMembership = await tx.membership.findUnique({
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

    if (!actorMembership || !actorMembership.user.isActive) {
      throw new AppError(
        "You are not authorized to manage this organization's members",
        403,
      );
    }

    const targetMembership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
      select: {
        id: true,
        role: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!targetMembership) {
      throw new AppError("Organization member not found", 404);
    }

    if (targetMembership.role === "OWNER") {
      throw new AppError(
        mode === "VOLUNTARY_LEAVE"
          ? "You must transfer ownership before leaving this organization"
          : "The OWNER cannot be removed. Ownership must be transferred first",
        403,
      );
    }

    if (mode === "REMOVED") {
      const canRemove =
        actorMembership.role === "OWNER" ||
        (actorMembership.role === "ADMIN" &&
          targetMembership.role === "MEMBER");

      if (!canRemove) {
        throw new AppError(
          "You are not authorized to remove this organization member",
          403,
        );
      }
    } else if (
      actorMembership.role !== "ADMIN" &&
      actorMembership.role !== "MEMBER"
    ) {
      throw new AppError(
        "The OWNER must transfer ownership before leaving this organization",
        403,
      );
    }

    const actorName = `${actorMembership.user.firstName} ${actorMembership.user.lastName}`;

    const endedByUserId = actorUserId;
    const departureType = mode === "REMOVED" ? "REMOVED" : "VOLUNTARY_LEAVE";

    // Use PostgreSQL's transaction timestamp and interval arithmetic
    // so the retention deadline exactly matches the database constraint.
    const terminatedHistory = await tx.$queryRaw<
      { id: string; endedAt: Date; retentionExpiresAt: Date }[]
    >`
      UPDATE "MembershipHistory"
      SET
        "roleAtEnd" = CAST(${targetMembership.role} AS "MembershipRole"),
        "endedAt" = CURRENT_TIMESTAMP,
        "departureType" = CAST(${departureType} AS "MembershipDepartureType"),
        "retentionExpiresAt" = CURRENT_TIMESTAMP + INTERVAL '12 months',
        "endedByUserId" = ${endedByUserId},
        "endedByNameSnapshot" = ${actorName}
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${targetUserId}
        AND "endedAt" IS NULL
      RETURNING
        "id",
        "endedAt",
        "retentionExpiresAt"
    `;

    if (terminatedHistory.length !== 1) {
      throw new AppError(
        "The active membership history record is missing or inconsistent",
        500,
      );
    }

    await createOrganizationAuditLog(tx, {
      organizationId,
      actorUserId,
      actorNameSnapshot: actorName,
      subjectUserId: targetUserId,
      subjectFirstNameSnapshot: targetMembership.user.firstName,
      subjectLastNameSnapshot: targetMembership.user.lastName,
      eventType:
        mode === "REMOVED"
          ? AUDIT_EVENTS.MEMBER_REMOVED
          : AUDIT_EVENTS.MEMBER_LEFT,
      previousRole: targetMembership.role,
      details: {
        departureType,
        membershipHistoryId: terminatedHistory[0].id,
      },
    });

    const deletion = await tx.membership.deleteMany({
      where: {
        id: targetMembership.id,
        organizationId,
        userId: targetUserId,
      },
    });

    if (deletion.count !== 1) {
      throw new AppError("The active membership could not be terminated", 500);
    }

    return {
      organizationId,
      userId: targetUserId,
      previousRole: targetMembership.role,
      departureType,
      endedAt: terminatedHistory[0].endedAt,
      retentionExpiresAt: terminatedHistory[0].retentionExpiresAt,
    };
  });
};

export const removeOrganizationMember = async (
  organizationId: string,
  actorUserId: string,
  targetUserId: string,
) => {
  return terminateOrganizationMembership(
    organizationId,
    actorUserId,
    targetUserId,
    "REMOVED",
  );
};

export const leaveOrganization = async (
  organizationId: string,
  actorUserId: string,
) => {
  return terminateOrganizationMembership(
    organizationId,
    actorUserId,
    actorUserId,
    "VOLUNTARY_LEAVE",
  );
};

export const transferOrganizationOwnership = async (
  organizationId: string,
  actorUserId: string,
  targetUserId: string,
) => {
  return prisma.$transaction(async (tx) => {
    // Serialize membership mutations before acquiring row locks.
    await acquireMembershipMutationLock(tx);

    const organizationLocked = await lockOrganization(tx, organizationId);

    if (!organizationLocked) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        archivedAt: true,
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.terminatedAt) {
      throw new AppError(
        "This organization has been permanently terminated.",
        409,
      );
    }

    if (organization.archivedAt || organization.suspendedAt) {
      throw new AppError(
        "Membership operations are unavailable for archived or suspended organizations",
        403,
      );
    }

    if (actorUserId === targetUserId) {
      throw new AppError("You are already the owner of this organization", 409);
    }

    const lockedUserIds = await lockUsers(tx, [actorUserId, targetUserId]);

    if (!lockedUserIds.has(actorUserId)) {
      throw new AppError("You are not authorized to transfer ownership", 403);
    }

    if (!lockedUserIds.has(targetUserId)) {
      throw new AppError("Organization member not found", 404);
    }

    await lockMemberships(tx, organizationId, [actorUserId, targetUserId]);

    const actorMembership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: actorUserId,
          organizationId,
        },
      },
      select: {
        id: true,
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

    if (!actorMembership || actorMembership.role !== "OWNER") {
      throw new AppError(
        "Only the current organization owner can transfer ownership",
        403,
      );
    }

    if (!actorMembership.user.isActive) {
      throw new AppError(
        "Your account must be active to transfer ownership",
        403,
      );
    }

    const targetMembership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
      select: {
        id: true,
        role: true,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            isActive: true,
            emailVerified: true,
          },
        },
      },
    });

    if (!targetMembership) {
      throw new AppError("Organization member not found", 404);
    }

    if (targetMembership.role === "OWNER") {
      throw new AppError("The selected member is already an owner", 409);
    }

    if (!targetMembership.user.isActive) {
      throw new AppError("The incoming owner must have an active account", 403);
    }

    if (!targetMembership.user.emailVerified) {
      throw new AppError(
        "The incoming owner must verify their email address first",
        403,
      );
    }

    // Check the incoming owner's capacity while the membership
    // mutation mutex and both user row locks are still held.
    await assertOrganizationOwnershipCapacity(tx, targetUserId);

    // Ownership transfer automatically cancels any active deletion request.
    const deletionCancellationTime = new Date();

    const cancelledDeletionRequests =
      await tx.organizationDeletionRequest.updateMany({
        where: {
          organizationId,
          status: {
            in: ["PENDING_CONFIRMATION", "GRACE_PERIOD"],
          },
        },
        data: {
          status: "CANCELLED",
          cancelledAt: deletionCancellationTime,
          cancelledByUserId: actorUserId,
          cancellationReason: "Ownership transferred",
          confirmationPhraseHash: null,
          confirmationExpiresAt: null,
          updatedAt: deletionCancellationTime,
        },
      });

    if (cancelledDeletionRequests.count > 0) {
      await createOrganizationAuditLog(tx, {
        organizationId,
        actorUserId,
        actorNameSnapshot: `${actorMembership.user.firstName} ${actorMembership.user.lastName}`,
        eventType: AUDIT_EVENTS.ORGANIZATION_DELETION_CANCELLED,
        details: {
          reason: "Ownership transferred",
          cancelledRequestCount: cancelledDeletionRequests.count,
        },
      });
    }

    // Demote the outgoing owner first to respect the partial
    // unique index. The deferred constraint validates the final
    // state when this transaction commits.
    const outgoingMembership = await tx.membership.update({
      where: { id: actorMembership.id },
      data: { role: "ADMIN" },
      select: {
        id: true,
        userId: true,
        organizationId: true,
        role: true,
        createdAt: true,
      },
    });

    const incomingMembership = await tx.membership.update({
      where: { id: targetMembership.id },
      data: { role: "OWNER" },
      select: {
        id: true,
        userId: true,
        organizationId: true,
        role: true,
        createdAt: true,
      },
    });

    const auditLog = await createOrganizationAuditLog(tx, {
      organizationId,
      actorUserId,
      actorNameSnapshot: `${actorMembership.user.firstName} ${actorMembership.user.lastName}`,
      subjectUserId: targetUserId,
      subjectFirstNameSnapshot: targetMembership.user.firstName,
      subjectLastNameSnapshot: targetMembership.user.lastName,
      eventType: AUDIT_EVENTS.OWNERSHIP_TRANSFERRED,
      previousRole: targetMembership.role,
      newRole: "OWNER",
      details: {
        outgoingOwner: {
          userId: actorUserId,
          firstName: actorMembership.user.firstName,
          lastName: actorMembership.user.lastName,
          previousRole: "OWNER",
          newRole: "ADMIN",
        },
        incomingOwner: {
          userId: targetUserId,
          firstName: targetMembership.user.firstName,
          lastName: targetMembership.user.lastName,
          previousRole: targetMembership.role,
          newRole: "OWNER",
        },
      },
    });

    return {
      outgoingMembership,
      incomingMembership,
      auditLog,
    };
  });
};
