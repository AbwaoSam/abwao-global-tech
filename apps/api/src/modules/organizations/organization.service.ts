import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import type { CreateOrganizationInput } from "./organization.schema";

const FREE_ORGANIZATION_LIMIT = 2;

export const createOrganization = async (
  userId: string,
  data: CreateOrganizationInput
) => {
  return prisma.$transaction(async (tx) => {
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
        403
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
        403
      );
    }

    // Create the organization and its owner membership atomically.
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

    return organization;
  });
};