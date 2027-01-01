import { createHash, randomBytes } from "node:crypto";
import prisma from "../../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";
import { sendOrganizationInvitationEmail } from "../auth/email.service";
import type { CreateOrganizationInvitationInput } from "./organization-invitation.schema";
import { createOrganizationAuditLog } from "../audit/audit.service";
import { AUDIT_EVENTS } from "../audit/audit-events";
import { acquireMembershipMutationLock } from "./membership-mutation-lock";

const INVITATION_EXPIRY_DAYS = 7;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

type TransactionClient = Prisma.TransactionClient;

type ServiceError = {
  kind: "error";
  message: string;
  statusCode: number;
};

const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

const isPrismaUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const lockOrganization = async (
  tx: TransactionClient,
  organizationId: string,
): Promise<boolean> => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "Organization"
    WHERE "id" = ${organizationId}
    FOR SHARE
  `;

  return rows.length === 1;
};

const lockOrganizationForUpdate = async (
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

const lockUser = async (
  tx: TransactionClient,
  userId: string,
): Promise<boolean> => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "User"
    WHERE "id" = ${userId}
    FOR UPDATE
  `;

  return rows.length === 1;
};

/**
 * Locks multiple user rows in a deterministic order.
 * This avoids deadlocks when two users invite each other concurrently.
 */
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

const lockMembership = async (
  tx: TransactionClient,
  userId: string,
  organizationId: string,
): Promise<void> => {
  await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "Membership"
    WHERE "userId" = ${userId}
      AND "organizationId" = ${organizationId}
    FOR UPDATE
  `;
};

const lockInvitation = async (
  tx: TransactionClient,
  invitationId: string,
): Promise<boolean> => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "OrganizationInvitation"
    WHERE "id" = ${invitationId}
    FOR UPDATE
  `;

  return rows.length === 1;
};

const getDatabaseTime = async (tx: TransactionClient): Promise<Date> => {
  const rows = await tx.$queryRaw<{ now: Date }[]>`
    SELECT clock_timestamp() AS "now"
  `;

  return rows[0]!.now;
};

const expirePendingInvitation = async (
  tx: TransactionClient,
  invitationId: string,
): Promise<void> => {
  await tx.$executeRaw`
    UPDATE "OrganizationInvitation"
    SET "status" = 'EXPIRED'
    WHERE "id" = ${invitationId}
      AND "status" = 'PENDING'
      AND "expiresAt" <= clock_timestamp()
  `;
};

/**
 * Creates an organization invitation.
 *
 * The inviter's identity must come from trusted authentication context,
 * not from request data.
 */
export const createOrganizationInvitation = async (
  organizationId: string,
  invitedById: string,
  data: CreateOrganizationInvitationInput,
  sendEmail: typeof sendOrganizationInvitationEmail = sendOrganizationInvitationEmail,
) => {
  const email = data.email.trim().toLowerCase();
  const frontendBaseUrl = process.env.FRONTEND_BASE_URL;

  if (!frontendBaseUrl) {
    throw new AppError("Frontend URL configuration is missing", 500);
  }

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);

  let invitation;

  try {
    invitation = await prisma.$transaction(async (tx) => {
      // Lock the organization first. Organization operations should
      // consistently acquire this lock before user and membership locks.
      const organizationLocked = await lockOrganization(tx, organizationId);

      if (!organizationLocked) {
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
          select: { id: true },
        });

      if (activeDeletionRequest) {
        throw new AppError(
          "New invitations cannot be created while an organization deletion request is active.",
          409,
        );
      }

      if (organization.archivedAt || organization.suspendedAt) {
        throw new AppError(
          "This organization is no longer accepting invitations",
          403,
        );
      }

      const platformConfiguration = await tx.platformConfiguration.findUnique({
        where: { id: "platform" },
        select: { operatorOrganizationId: true },
      });

      const isOfficialOrganization =
        platformConfiguration?.operatorOrganizationId === organizationId;

      const invitedUser = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });

      // Lock the inviter and an existing invitee in deterministic order.
      const userIds = invitedUser
        ? [invitedById, invitedUser.id]
        : [invitedById];

      const lockedUsers = await lockUsers(tx, userIds);

      if (!lockedUsers.has(invitedById)) {
        throw new AppError("Inviting user not found", 404);
      }

      const inviter = await tx.user.findUnique({
        where: { id: invitedById },
        select: {
          id: true,
          isActive: true,
          emailVerified: true,
        },
      });

      if (!inviter || !inviter.isActive) {
        throw new AppError("Your account is inactive", 403);
      }

      if (!inviter.emailVerified) {
        throw new AppError(
          "Please verify your email address before inviting users",
          403,
        );
      }

      await lockMembership(tx, invitedById, organizationId);

      const inviterMembership = await tx.membership.findUnique({
        where: {
          userId_organizationId: {
            userId: invitedById,
            organizationId,
          },
        },
        select: { role: true },
      });

      if (!inviterMembership) {
        throw new AppError("You are not a member of this organization", 403);
      }

      let isActiveHrEmployee = false;

      if (isOfficialOrganization) {
        const employeeRows = await tx.$queryRaw<
          { id: string; status: string; department: string }[]
        >`
    SELECT "id", "status"::text AS "status", "department"
    FROM "PlatformEmployee"
    WHERE "userId" = ${invitedById}
    FOR UPDATE
  `;

        const employee = employeeRows[0];

        if (
          employee &&
          ["HR", "HUMAN RESOURCES"].includes(
            employee.department.trim().toUpperCase(),
          )
        ) {
          if (employee.status !== "ACTIVE") {
            throw new AppError(
              "Only active HR employees can send official invitations.",
              403,
            );
          }

          isActiveHrEmployee = true;

          if (data.role !== "MEMBER") {
            throw new AppError(
              "HR employees can only invite members to AGTE Official.",
              403,
            );
          }
        }
      }

      if (inviterMembership.role === "MEMBER" && !isActiveHrEmployee) {
        throw new AppError(
          "Members are not allowed to invite other users",
          403,
        );
      }

      if (inviterMembership.role === "ADMIN" && data.role !== "MEMBER") {
        throw new AppError("Administrators can only invite members", 403);
      }

      // If the invitee already has an account, its row is locked above.
      // This serializes invitation creation against acceptance for that user.
      if (invitedUser && lockedUsers.has(invitedUser.id)) {
        const existingMembership = await tx.membership.findUnique({
          where: {
            userId_organizationId: {
              userId: invitedUser.id,
              organizationId,
            },
          },
          select: { id: true },
        });

        if (existingMembership) {
          throw new AppError(
            "This user is already a member of the organization",
            409,
          );
        }
      }

      const databaseNow = await getDatabaseTime(tx);
      const expiresAt = new Date(
        databaseNow.getTime() + INVITATION_EXPIRY_DAYS * MILLISECONDS_PER_DAY,
      );

      // Expired pending invitations must stop occupying the partial
      // unique index before a replacement invitation is created.
      await tx.$executeRaw`
        UPDATE "OrganizationInvitation"
        SET "status" = 'EXPIRED'
        WHERE "organizationId" = ${organizationId}
          AND LOWER("email") = ${email}
          AND "status" = 'PENDING'
          AND "expiresAt" <= clock_timestamp()
      `;

      const existingPendingInvitation =
        await tx.organizationInvitation.findFirst({
          where: {
            organizationId,
            email,
            status: "PENDING",
          },
          select: { id: true },
        });

      if (existingPendingInvitation) {
        throw new AppError(
          "A pending invitation already exists for this email address",
          409,
        );
      }

      return tx.organizationInvitation.create({
        data: {
          email,
          organizationId,
          invitedById,
          role: data.role,
          tokenHash,
          expiresAt,
        },
        select: {
          id: true,
          email: true,
          organizationId: true,
          invitedById: true,
          role: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
      });
    });
  } catch (error) {
    // The partial unique index is the final protection against two
    // concurrent requests creating pending invitations for the same
    // organization and normalized email address.
    if (isPrismaUniqueConstraintError(error)) {
      const existingPendingInvitation =
        await prisma.organizationInvitation.findFirst({
          where: {
            organizationId,
            email,
            status: "PENDING",
          },
          select: { id: true },
        });

      if (existingPendingInvitation) {
        throw new AppError(
          "A pending invitation already exists for this email address",
          409,
        );
      }
    }

    throw error;
  }

  const invitationUrl =
    `${frontendBaseUrl.replace(/\/+$/, "")}` +
    `/invitations/accept?token=${rawToken}`;

  try {
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true },
    });

    await sendEmail(email, invitationUrl, organization.name, data.role);
  } catch {
    // Email delivery happens after the invitation transaction commits.
    // Revoke it only if it is still pending. If acceptance, revocation,
    // or expiry wins the race, preserve that terminal state.
    await prisma.$transaction(async (tx) => {
      const organizationLocked = await lockOrganization(tx, organizationId);

      if (!organizationLocked) {
        return;
      }

      const invitationLocked = await lockInvitation(tx, invitation.id);

      if (!invitationLocked) {
        return;
      }

      const currentInvitation = await tx.organizationInvitation.findUnique({
        where: { id: invitation.id },
        select: { status: true },
      });

      if (!currentInvitation || currentInvitation.status !== "PENDING") {
        return;
      }

      // Use one materialized database timestamp for both the expiry
      // decision and the state transition.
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
        WHERE invitation."id" = ${invitation.id}
          AND invitation."organizationId" = ${organizationId}
          AND invitation."status" = 'PENDING'
      `;
    });

    throw new AppError(
      "Unable to send the organization invitation email. Please try again.",
      503,
    );
  }

  return invitation;
};

/**
 * Accepts an invitation using the raw token received by email.
 *
 * The invitation status change and membership creation happen in the
 * same transaction.
 */
export const acceptOrganizationInvitation = async (
  userId: string,
  rawToken: string,
) => {
  const tokenHash = hashToken(rawToken);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const initialInvitation = await tx.organizationInvitation.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          organizationId: true,
        },
      });

      if (!initialInvitation) {
        throw new AppError("Invalid organization invitation", 404);
      }

      // Serialize membership mutations before acquiring row locks.
      await acquireMembershipMutationLock(tx);

      const organizationLocked = await lockOrganizationForUpdate(
        tx,
        initialInvitation.organizationId,
      );

      if (!organizationLocked) {
        throw new AppError("Organization not found", 404);
      }

      const userExists = await lockUser(tx, userId);

      if (!userExists) {
        throw new AppError("User not found", 404);
      }

      await lockMembership(tx, userId, initialInvitation.organizationId);

      const invitationLocked = await lockInvitation(tx, initialInvitation.id);

      if (!invitationLocked) {
        throw new AppError("Invalid organization invitation", 404);
      }

      const invitation = await tx.organizationInvitation.findUnique({
        where: { id: initialInvitation.id },
        include: {
          organization: {
            select: {
              id: true,
              name: true,
              archivedAt: true,
              suspendedAt: true,
              terminatedAt: true,
            },
          },
        },
      });

      if (!invitation) {
        throw new AppError("Invalid organization invitation", 404);
      }

      if (invitation.status === "ACCEPTED") {
        throw new AppError("This invitation has already been accepted", 409);
      }

      if (invitation.status === "REVOKED") {
        throw new AppError("This invitation has been revoked", 409);
      }

      if (invitation.status === "EXPIRED") {
        throw new AppError("This invitation has expired", 400);
      }

      if (
        invitation.expiresAt.getTime() <= (await getDatabaseTime(tx)).getTime()
      ) {
        await expirePendingInvitation(tx, invitation.id);

        return {
          kind: "error",
          message: "This invitation has expired",
          statusCode: 400,
        } satisfies ServiceError;
      }

      if (invitation.organization.terminatedAt) {
        throw new AppError(
          "This organization has been permanently terminated.",
          409,
        );
      }

      const activeDeletionRequest =
        await tx.organizationDeletionRequest.findFirst({
          where: {
            organizationId: invitation.organizationId,
            status: {
              in: ["PENDING_CONFIRMATION", "GRACE_PERIOD"],
            },
          },
          select: { id: true },
        });

      if (activeDeletionRequest) {
        throw new AppError(
          "Invitations cannot be accepted while an organization deletion request is active.",
          409,
        );
      }

      if (
        invitation.organization.archivedAt ||
        invitation.organization.suspendedAt
      ) {
        throw new AppError(
          "This organization is no longer accepting invitations",
          403,
        );
      }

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
          "Please verify your email address before accepting an invitation",
          403,
        );
      }

      if (user.email.trim().toLowerCase() !== invitation.email) {
        throw new AppError(
          "This invitation was sent to a different email address",
          403,
        );
      }

      const existingMembership = await tx.membership.findUnique({
        where: {
          userId_organizationId: {
            userId,
            organizationId: invitation.organizationId,
          },
        },
        select: { id: true },
      });

      if (existingMembership) {
        throw new AppError(
          "This user is already a member of the organization",
          409,
        );
      }

      // The database clock is used for the status transition and expiry
      // predicate, so there is no application/database clock disagreement.
      const claimedInvitation = await tx.$queryRaw<{ id: string }[]>`
        WITH database_time AS MATERIALIZED (
          SELECT clock_timestamp() AS "now"
        )
        UPDATE "OrganizationInvitation" AS invitation
        SET
          "status" = 'ACCEPTED',
          "acceptedAt" = database_time."now"
        FROM database_time
        WHERE invitation."id" = ${invitation.id}
          AND invitation."status" = 'PENDING'
          AND invitation."expiresAt" > database_time."now"
        RETURNING invitation."id"
      `;

      if (claimedInvitation.length !== 1) {
        await expirePendingInvitation(tx, invitation.id);

        const currentInvitation = await tx.organizationInvitation.findUnique({
          where: { id: invitation.id },
          select: { status: true },
        });

        if (currentInvitation?.status === "EXPIRED") {
          return {
            kind: "error",
            message: "This invitation has expired",
            statusCode: 400,
          } satisfies ServiceError;
        }

        throw new AppError("This invitation is no longer available", 409);
      }

      const membership = await tx.membership.create({
        data: {
          userId,
          organizationId: invitation.organizationId,
          role: invitation.role,
        },
        select: {
          id: true,
          userId: true,
          organizationId: true,
          role: true,
          createdAt: true,
        },
      });

      await tx.membershipHistory.create({
        data: {
          organizationId: invitation.organizationId,
          userId: user.id,
          memberFirstNameSnapshot: user.firstName,
          memberLastNameSnapshot: user.lastName,
          memberEmailSnapshot: user.email,
          roleAtStart: membership.role,
          startedAt: membership.createdAt,
        },
      });

      await createOrganizationAuditLog(tx, {
        organizationId: invitation.organizationId,
        actorUserId: user.id,
        actorNameSnapshot: `${user.firstName} ${user.lastName}`,
        subjectUserId: user.id,
        subjectFirstNameSnapshot: user.firstName,
        subjectLastNameSnapshot: user.lastName,
        eventType: AUDIT_EVENTS.MEMBER_ADDED,
        newRole: membership.role,
        details: {
          invitationId: invitation.id,
        },
      });

      return {
        kind: "success" as const,
        invitationId: invitation.id,
        organization: invitation.organization,
        membership,
      };
    });

    if (result.kind === "error") {
      throw new AppError(result.message, result.statusCode);
    }

    return result;
  } catch (error) {
    if (isPrismaUniqueConstraintError(error)) {
      const invitation = await prisma.organizationInvitation.findUnique({
        where: { tokenHash },
        select: { organizationId: true },
      });

      if (invitation) {
        const existingMembership = await prisma.membership.findUnique({
          where: {
            userId_organizationId: {
              userId,
              organizationId: invitation.organizationId,
            },
          },
          select: { id: true },
        });

        if (existingMembership) {
          throw new AppError(
            "This user is already a member of the organization",
            409,
          );
        }
      }
    }

    throw error;
  }
};

/**
 * Revokes a pending invitation.
 *
 * OWNER can revoke ADMIN and MEMBER invitations.
 * ADMIN can revoke MEMBER invitations only.
 */
export const revokeOrganizationInvitation = async (
  organizationId: string,
  invitationId: string,
  revokedById: string,
) => {
  const result = await prisma.$transaction(async (tx) => {
    const organizationLocked = await lockOrganization(tx, organizationId);

    if (!organizationLocked) {
      throw new AppError("Organization not found", 404);
    }

    const actorExists = await lockUser(tx, revokedById);

    if (!actorExists) {
      throw new AppError("User not found", 404);
    }

    const actor = await tx.user.findUnique({
      where: { id: revokedById },
      select: {
        id: true,
        isActive: true,
      },
    });

    if (!actor || !actor.isActive) {
      throw new AppError("Your account is inactive", 403);
    }

    await lockMembership(tx, revokedById, organizationId);

    const actorMembership = await tx.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: revokedById,
          organizationId,
        },
      },
      select: { role: true },
    });

    if (!actorMembership || actorMembership.role === "MEMBER") {
      throw new AppError(
        "You are not allowed to revoke organization invitations",
        403,
      );
    }

    const initialInvitation = await tx.organizationInvitation.findUnique({
      where: { id: invitationId },
      select: {
        id: true,
        organizationId: true,
      },
    });

    if (
      !initialInvitation ||
      initialInvitation.organizationId !== organizationId
    ) {
      throw new AppError("Organization invitation not found", 404);
    }

    const invitationLocked = await lockInvitation(tx, invitationId);

    if (!invitationLocked) {
      throw new AppError("Organization invitation not found", 404);
    }

    const invitation = await tx.organizationInvitation.findUnique({
      where: { id: invitationId },
      select: {
        id: true,
        organizationId: true,
        role: true,
        status: true,
        expiresAt: true,
      },
    });

    if (!invitation || invitation.organizationId !== organizationId) {
      throw new AppError("Organization invitation not found", 404);
    }

    if (invitation.status === "EXPIRED") {
      throw new AppError("This invitation has expired", 400);
    }

    if (invitation.status !== "PENDING") {
      throw new AppError("Only pending invitations can be revoked", 409);
    }

    if (actorMembership.role === "ADMIN" && invitation.role !== "MEMBER") {
      throw new AppError(
        "Administrators can only revoke member invitations",
        403,
      );
    }

    if (
      invitation.expiresAt.getTime() <= (await getDatabaseTime(tx)).getTime()
    ) {
      await expirePendingInvitation(tx, invitation.id);

      return {
        kind: "error",
        message: "This invitation has expired",
        statusCode: 400,
      } satisfies ServiceError;
    }

    const revokedInvitation = await tx.$queryRaw<
      { id: string; revokedAt: Date }[]
    >`
      WITH database_time AS MATERIALIZED (
        SELECT clock_timestamp() AS "now"
      )
      UPDATE "OrganizationInvitation" AS invitation
      SET
        "status" = 'REVOKED',
        "revokedAt" = database_time."now"
      FROM database_time
      WHERE invitation."id" = ${invitation.id}
        AND invitation."status" = 'PENDING'
        AND invitation."expiresAt" > database_time."now"
      RETURNING invitation."id", invitation."revokedAt"
    `;

    if (revokedInvitation.length !== 1) {
      await expirePendingInvitation(tx, invitation.id);

      const currentInvitation = await tx.organizationInvitation.findUnique({
        where: { id: invitation.id },
        select: { status: true },
      });

      if (currentInvitation?.status === "EXPIRED") {
        return {
          kind: "error",
          message: "This invitation has expired",
          statusCode: 400,
        } satisfies ServiceError;
      }

      throw new AppError("Only pending invitations can be revoked", 409);
    }

    return {
      kind: "success" as const,
      id: revokedInvitation[0]!.id,
      status: "REVOKED" as const,
      revokedAt: revokedInvitation[0]!.revokedAt,
    };
  });

  if (result.kind === "error") {
    throw new AppError(result.message, result.statusCode);
  }

  return result;
};
