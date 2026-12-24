import { getFounderPrisma } from "../../config/founder-prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";
import { acquireMembershipMutationLock } from "../organizations/membership-mutation-lock";

type TransactionClient = Prisma.TransactionClient;

const requireReason = (reason: string): string => {
  const normalized = reason.trim();

  if (!normalized) {
    throw new AppError("A reason is required for this action", 400);
  }

  return normalized;
};

const lockEmployees = async (
  tx: TransactionClient,
  employeeIds: string[],
): Promise<Map<string, string>> => {
  const uniqueIds = [...new Set(employeeIds)].sort();
  const employees = new Map<string, string>();

  for (const employeeId of uniqueIds) {
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT "id", "status"::text AS "status"
      FROM "PlatformEmployee"
      WHERE "id" = ${employeeId}
      FOR UPDATE
    `;

    if (rows.length === 1) {
      employees.set(rows[0].id, rows[0].status);
    }
  }

  return employees;
};

type LockedUser = {
  id: string;
  isActive: boolean;
  emailVerified: boolean;
};

const lockUsers = async (
  tx: TransactionClient,
  userIds: string[],
): Promise<Map<string, LockedUser>> => {
  const uniqueIds = [...new Set(userIds)].sort();
  const users = new Map<string, LockedUser>();

  for (const userId of uniqueIds) {
    const rows = await tx.$queryRaw<LockedUser[]>`
      SELECT "id", "isActive", "emailVerified"
      FROM "User"
      WHERE "id" = ${userId}
      FOR UPDATE
    `;

    if (rows.length === 1) {
      users.set(userId, rows[0]);
    }
  }

  return users;
};

const lockOfficialMemberships = async (
  tx: TransactionClient,
  organizationId: string,
  userIds: string[],
): Promise<Set<string>> => {
  const uniqueIds = [...new Set(userIds)].sort();
  const memberships = new Set<string>();

  for (const userId of uniqueIds) {
    const rows = await tx.$queryRaw<{ userId: string }[]>`
      SELECT "userId"
      FROM "Membership"
      WHERE
        "organizationId" = ${organizationId}
        AND "userId" = ${userId}
      FOR UPDATE
    `;

    if (rows.length > 0) {
      memberships.add(userId);
    }
  }

  return memberships;
};

const assertFounderAuthority = async (
  tx: TransactionClient,
  employeeId: string,
): Promise<void> => {
  const rows = await tx.$queryRaw<{ isFounder: boolean }[]>`
    SELECT public.is_platform_founder(${employeeId}) AS "isFounder"
  `;

  if (!rows[0]?.isFounder) {
    throw new AppError(
      "Only the designated founder can manage platform appointments",
      403,
    );
  }
};

export const createPlatformAppointment = async (
  actorEmployeeId: string,
  targetEmployeeId: string,
  roleCode: string,
  reason: string,
) => {
  const normalizedReason = requireReason(reason);

  const founderPrisma = getFounderPrisma();

  return founderPrisma.$transaction(async (tx) => {
    await acquireMembershipMutationLock(tx);

    const employeeLinks = await tx.platformEmployee.findMany({
      where: {
        id: { in: [...new Set([actorEmployeeId, targetEmployeeId])] },
      },
      select: { id: true, userId: true },
    });

    const employeeUserIds = new Map(
      employeeLinks.map((employee) => [employee.id, employee.userId]),
    );

    if (!employeeUserIds.has(actorEmployeeId)) {
      throw new AppError("Acting platform employee not found", 404);
    }

    if (!employeeUserIds.has(targetEmployeeId)) {
      throw new AppError("Target platform employee not found", 404);
    }

    const configuration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (!configuration) {
      throw new AppError("Platform configuration not found", 500);
    }

    const organizations = await tx.$queryRaw<
      { id: string; archivedAt: Date | null }[]
    >`
      SELECT "id", "archivedAt"
      FROM "Organization"
      WHERE "id" = ${configuration.operatorOrganizationId}
      FOR UPDATE
    `;

    if (organizations.length !== 1 || organizations[0].archivedAt !== null) {
      throw new AppError("AGTE Official organization is unavailable", 409);
    }

    const actorUserId = employeeUserIds.get(actorEmployeeId)!;
    const targetUserId = employeeUserIds.get(targetEmployeeId)!;
    const userIds = [actorUserId, targetUserId];

    const users = await lockUsers(tx, userIds);

    for (const userId of new Set(userIds)) {
      const user = users.get(userId);

      if (!user || !user.isActive || !user.emailVerified) {
        throw new AppError(
          "Platform employees must have active, email-verified accounts",
          409,
        );
      }
    }

    const memberships = await lockOfficialMemberships(
      tx,
      configuration.operatorOrganizationId,
      userIds,
    );

    for (const userId of new Set(userIds)) {
      if (!memberships.has(userId)) {
        throw new AppError(
          "Platform employees must be active members of AGTE Official",
          409,
        );
      }
    }

    const employees = await lockEmployees(tx, [
      actorEmployeeId,
      targetEmployeeId,
    ]);

    const actorStatus = employees.get(actorEmployeeId);
    const targetStatus = employees.get(targetEmployeeId);

    if (!actorStatus) {
      throw new AppError("Acting platform employee not found", 404);
    }

    if (actorStatus !== "ACTIVE") {
      throw new AppError("Your platform employment is not active", 403);
    }

    await assertFounderAuthority(tx, actorEmployeeId);

    if (!targetStatus) {
      throw new AppError("Target platform employee not found", 404);
    }

    if (targetStatus !== "ACTIVE") {
      throw new AppError(
        "Only active platform employees can receive appointments",
        403,
      );
    }

    const role = await tx.platformRole.findUnique({
      where: { code: roleCode },
      select: { id: true, code: true, name: true },
    });

    if (!role) {
      throw new AppError("Platform role not found", 404);
    }

    const appointment = await tx.platformAppointment.create({
      data: {
        employeeId: targetEmployeeId,
        platformRoleId: role.id,
        appointedByEmployeeId: actorEmployeeId,
      },
    });

    await tx.platformAppointmentHistory.create({
      data: {
        appointmentId: appointment.id,
        action: "APPOINTED",
        actorEmployeeId,
        reason: normalizedReason,
      },
    });

    return { appointment, role };
  });
};

export const revokePlatformAppointment = async (
  actorEmployeeId: string,
  appointmentId: string,
  reason: string,
) => {
  const normalizedReason = requireReason(reason);

  const founderPrisma = getFounderPrisma();

  return founderPrisma.$transaction(async (tx) => {
    const employees = await lockEmployees(tx, [actorEmployeeId]);
    const actorStatus = employees.get(actorEmployeeId);

    if (!actorStatus) {
      throw new AppError("Acting platform employee not found", 404);
    }

    if (actorStatus !== "ACTIVE") {
      throw new AppError("Your platform employment is not active", 403);
    }

    await assertFounderAuthority(tx, actorEmployeeId);

    const lockedAppointments = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "PlatformAppointment"
      WHERE "id" = ${appointmentId}
      FOR UPDATE
    `;

    if (lockedAppointments.length !== 1) {
      throw new AppError("Platform appointment not found", 404);
    }

    const appointment = await tx.platformAppointment.findUnique({
      where: { id: appointmentId },
      select: {
        id: true,
        status: true,
      },
    });

    if (!appointment) {
      throw new AppError("Platform appointment not found", 404);
    }

    if (appointment.status !== "ACTIVE") {
      throw new AppError("This appointment has already been revoked", 409);
    }

    const revokedAt = new Date();

    const updatedAppointment = await tx.platformAppointment.update({
      where: { id: appointmentId },
      data: {
        status: "REVOKED",
        revokedAt,
      },
    });

    await tx.platformAppointmentHistory.create({
      data: {
        appointmentId,
        action: "REVOKED",
        actorEmployeeId,
        reason: normalizedReason,
      },
    });

    return updatedAppointment;
  });
};
