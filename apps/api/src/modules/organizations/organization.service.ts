import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import type { CreateOrganizationInput } from "./organization.schema";
import { createOrganizationAuditLog } from "../audit/audit.service";
import { AUDIT_EVENTS } from "../audit/audit-events";
import { acquireMembershipMutationLock } from "./membership-mutation-lock";

const FREE_ORGANIZATION_LIMIT = 2;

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
    const ownedOrganizationCount = await tx.membership.count({
      where: {
        userId,
        role: "OWNER",
      },
    });

    if (ownedOrganizationCount >= FREE_ORGANIZATION_LIMIT) {
      throw new AppError(
        "You have reached your organization limit. Upgrade your plan to create more organizations.",
        403,
      );
    }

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
