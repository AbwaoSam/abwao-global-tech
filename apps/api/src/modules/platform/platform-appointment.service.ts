import prisma from "../../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";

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

  return prisma.$transaction(async (tx) => {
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
      select: {
        id: true,
        code: true,
        name: true,
      },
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

    return {
      appointment,
      role,
    };
  });
};

export const revokePlatformAppointment = async (
  actorEmployeeId: string,
  appointmentId: string,
  reason: string,
) => {
  const normalizedReason = requireReason(reason);

  return prisma.$transaction(async (tx) => {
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
