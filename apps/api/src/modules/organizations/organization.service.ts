import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import type { CreateOrganizationInput } from "./organization.schema";
import { createOrganizationAuditLog } from "../audit/audit.service";
import { AUDIT_EVENTS } from "../audit/audit-events";
import { acquireMembershipMutationLock } from "./membership-mutation-lock";
import { assertOrganizationOwnershipCapacity } from "./organization-capacity.service";

export const createOrganization = async (
  userId: string,
  data: CreateOrganizationInput,
) => {
  return prisma.$transaction(async (tx) => {
    // Serialize membership mutations before acquiring any row locks.
    await acquireMembershipMutationLock(tx);

    // Lock the user row to prevent concurrent quota bypass.
    const users = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${userId}
      FOR UPDATE
    `;

    if (users.length === 0) {
      throw new AppError("User not found", 404);
    }

    // Verify that the account is active and email-verified.
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        emailVerified: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new AppError("Your account is inactive", 403);
    }

    if (!user.emailVerified) {
      throw new AppError(
        "Please verify your email address before creating an organization",
        403,
      );
    }

    // Count all organizations owned by this user.
    // Archived organizations still consume ownership capacity.
    await assertOrganizationOwnershipCapacity(tx, userId);

    // Create the organization and its initial OWNER membership atomically.
    const organization = await tx.organization.create({
      data: {
        name: data.name,
        description: data.description,
        memberships: {
          create: {
            user: {
              connect: {
                id: userId,
              },
            },
            role: "OWNER",
          },
        },
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
        memberships: {
          where: {
            userId,
            role: "OWNER",
          },
          select: {
            role: true,
            createdAt: true,
          },
        },
      },
    });

    const ownerMembership = organization.memberships[0];

    if (!ownerMembership) {
      throw new AppError(
        "Failed to create the initial organization owner membership",
        500,
      );
    }

    // Start the OWNER's continuous membership history.
    await tx.membershipHistory.create({
      data: {
        organizationId: organization.id,
        userId: user.id,
        memberFirstNameSnapshot: user.firstName,
        memberLastNameSnapshot: user.lastName,
        memberEmailSnapshot: user.email,
        roleAtStart: ownerMembership.role,
        startedAt: ownerMembership.createdAt,
      },
    });

    // Record the initial membership in the organization audit log.
    await createOrganizationAuditLog(tx, {
      organizationId: organization.id,
      actorUserId: user.id,
      actorNameSnapshot: `${user.firstName} ${user.lastName}`,
      subjectUserId: user.id,
      subjectFirstNameSnapshot: user.firstName,
      subjectLastNameSnapshot: user.lastName,
      eventType: AUDIT_EVENTS.MEMBER_ADDED,
      newRole: ownerMembership.role,
      details: {
        source: "ORGANIZATION_CREATION",
      },
    });

    return organization;
  });
};

const setOrganizationArchiveState = async (
  organizationId: string,
  actorUserId: string,
  action: "ARCHIVE" | "RESTORE",
) => {
  return prisma.$transaction(async (tx) => {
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
        name: true,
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

    const activeDeletionRequest =
      await tx.organizationDeletionRequest.findFirst({
        where: {
          organizationId,
          status: {
            in: ["PENDING_CONFIRMATION", "GRACE_PERIOD"],
          },
        },
        select: { id: true, status: true },
      });

    if (activeDeletionRequest) {
      throw new AppError(
        "Organization archive and restore actions are unavailable while an organization deletion request is active.",
        409,
      );
    }

    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organizationId) {
      throw new AppError(
        "AGTE Official cannot be archived or restored through organization owner actions",
        403,
      );
    }

    const lockedUsers = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${actorUserId}
      FOR UPDATE
    `;

    if (lockedUsers.length === 0) {
      throw new AppError("Your account is not authorized", 403);
    }

    await tx.$queryRaw`
      SELECT "id"
      FROM "Membership"
      WHERE "organizationId" = ${organizationId}
        AND "userId" = ${actorUserId}
      FOR UPDATE
    `;

    const ownerMembership = await tx.membership.findUnique({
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

    if (!ownerMembership || ownerMembership.role !== "OWNER") {
      throw new AppError(
        "Only the organization owner can perform this action",
        403,
      );
    }

    if (!ownerMembership.user.isActive) {
      throw new AppError("Your account must be active", 403);
    }

    if (organization.suspendedAt) {
      throw new AppError(
        "Organization archive and restore actions are unavailable while the organization is suspended",
        403,
      );
    }

    if (action === "ARCHIVE" && organization.archivedAt) {
      throw new AppError("Organization is already archived", 409);
    }

    if (action === "RESTORE" && !organization.archivedAt) {
      throw new AppError("Organization is not archived", 409);
    }

    const updatedOrganization = await tx.organization.update({
      where: { id: organizationId },
      data: {
        archivedAt: action === "ARCHIVE" ? new Date() : null,
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
      },
    });

    const auditLog = await createOrganizationAuditLog(tx, {
      organizationId,
      actorUserId,
      actorNameSnapshot: `${ownerMembership.user.firstName} ${ownerMembership.user.lastName}`,
      eventType:
        action === "ARCHIVE"
          ? AUDIT_EVENTS.ORGANIZATION_ARCHIVED
          : AUDIT_EVENTS.ORGANIZATION_RESTORED,
      details: {
        organizationName: organization.name,
      },
    });

    return {
      organization: updatedOrganization,
      auditLog,
    };
  });
};

export const archiveOrganization = (
  organizationId: string,
  actorUserId: string,
) => setOrganizationArchiveState(organizationId, actorUserId, "ARCHIVE");

export const restoreOrganization = (
  organizationId: string,
  actorUserId: string,
) => setOrganizationArchiveState(organizationId, actorUserId, "RESTORE");
