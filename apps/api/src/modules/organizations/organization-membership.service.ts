import prisma from "../../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";
import type { ChangeMembershipRoleInput } from "./organization-membership.schema";
import { createOrganizationAuditLog } from "../audit/audit.service";
import { AUDIT_EVENTS } from "../audit/audit-events";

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
    const organizationLocked = await lockOrganization(tx, organizationId);

    if (!organizationLocked) {
      throw new AppError("Organization not found", 404);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        archivedAt: true,
      },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    if (organization.archivedAt) {
      throw new AppError(
        "Membership management is unavailable for archived organizations",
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
