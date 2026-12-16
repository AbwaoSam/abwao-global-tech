import prisma from "../../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";

type TransactionClient = Prisma.TransactionClient;

type EmploymentStatus = "ACTIVE" | "SUSPENDED" | "TERMINATED";

type LockedEmployee = {
  id: string;
  status: string;
};

const requireReason = (reason: string): string => {
  const normalizedReason = reason.trim();

  if (!normalizedReason) {
    throw new AppError(
      "A reason is required for employment status changes.",
      400,
    );
  }

  return normalizedReason;
};

const lockEmployees = async (
  tx: TransactionClient,
  employeeIds: string[],
): Promise<Map<string, LockedEmployee>> => {
  const uniqueIds = [...new Set(employeeIds)].sort();
  const employees = new Map<string, LockedEmployee>();

  for (const employeeId of uniqueIds) {
    const rows = await tx.$queryRaw<LockedEmployee[]>`
      SELECT
        "id",
        "status"::text AS "status"
      FROM "PlatformEmployee"
      WHERE "id" = ${employeeId}
      FOR UPDATE
    `;

    if (rows.length > 0) {
      employees.set(employeeId, rows[0]);
    }
  }

  return employees;
};

const assertFounderAuthority = async (
  tx: TransactionClient,
  employeeId: string,
): Promise<void> => {
  const result = await tx.$queryRaw<{ isFounder: boolean }[]>`
    SELECT public.is_platform_founder(${employeeId}) AS "isFounder"
  `;

  if (!result[0]?.isFounder) {
    throw new AppError(
      "Only the platform founder can change employee status.",
      403,
    );
  }
};

export const changePlatformEmployeeStatus = async (
  actorEmployeeId: string,
  targetEmployeeId: string,
  newStatus: EmploymentStatus,
  reason: string,
) => {
  const normalizedReason = requireReason(reason);

  return prisma.$transaction(async (tx) => {
    const lockedEmployees = await lockEmployees(tx, [
      actorEmployeeId,
      targetEmployeeId,
    ]);

    const actor = lockedEmployees.get(actorEmployeeId);
    const target = lockedEmployees.get(targetEmployeeId);

    if (!actor) {
      throw new AppError("Acting platform employee was not found.", 404);
    }

    if (actor.status !== "ACTIVE") {
      throw new AppError(
        "Only active platform employees can perform this operation.",
        403,
      );
    }

    await assertFounderAuthority(tx, actorEmployeeId);

    if (!target) {
      throw new AppError("Target platform employee was not found.", 404);
    }

    if (actorEmployeeId === targetEmployeeId) {
      throw new AppError("You cannot change your own employment status.", 403);
    }

    const currentStatus = target.status as EmploymentStatus;

    if (currentStatus === "TERMINATED") {
      throw new AppError(
        "A terminated employee's status cannot be changed.",
        409,
      );
    }

    if (currentStatus === newStatus) {
      throw new AppError(
        `The employee already has the status ${newStatus}.`,
        409,
      );
    }

    const employee = await tx.platformEmployee.findUnique({
      where: { id: targetEmployeeId },
      select: {
        id: true,
        employeeNumber: true,
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        emailSnapshot: true,
        department: true,
        jobTitle: true,
      },
    });

    const actingEmployee = await tx.platformEmployee.findUnique({
      where: { id: actorEmployeeId },
      select: {
        employeeNumber: true,
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        emailSnapshot: true,
      },
    });

    if (!employee || !actingEmployee) {
      throw new AppError("Required employee records were not found.", 404);
    }

    let revokedAppointmentsCount = 0;

    if (newStatus === "SUSPENDED" || newStatus === "TERMINATED") {
      const activeAppointments = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id"
        FROM "PlatformAppointment"
        WHERE
          "employeeId" = ${targetEmployeeId}
          AND "status" = 'ACTIVE'::"PlatformAppointmentStatus"
        ORDER BY "id"
        FOR UPDATE
      `;

      for (const appointment of activeAppointments) {
        await tx.platformAppointment.update({
          where: { id: appointment.id },
          data: {
            status: "REVOKED",
            revokedAt: new Date(),
          },
        });

        await tx.platformAppointmentHistory.create({
          data: {
            appointmentId: appointment.id,
            action: "REVOKED",
            actorEmployeeId,
            reason: `Automatically revoked because employee status changed to ${newStatus}. Reason: ${normalizedReason}`,
          },
        });

        revokedAppointmentsCount++;
      }
    }

    const updatedEmployee = await tx.platformEmployee.update({
      where: { id: targetEmployeeId },
      data: {
        status: newStatus,
      },
      select: {
        id: true,
        employeeNumber: true,
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        emailSnapshot: true,
        department: true,
        jobTitle: true,
        status: true,
        updatedAt: true,
      },
    });

    await tx.employmentHistory.create({
      data: {
        employeeId: employee.id,
        changeType: "STATUS_CHANGED",

        employeeNumberSnapshot: employee.employeeNumber,
        firstNameSnapshot: employee.firstNameSnapshot,
        lastNameSnapshot: employee.lastNameSnapshot,
        emailSnapshot: employee.emailSnapshot,

        previousStatus: currentStatus,
        newStatus,

        previousDepartment: employee.department,
        newDepartment: employee.department,

        previousJobTitle: employee.jobTitle,
        newJobTitle: employee.jobTitle,

        performedByNameSnapshot: `${actingEmployee.firstNameSnapshot} ${actingEmployee.lastNameSnapshot}`,
        performedByEmailSnapshot: actingEmployee.emailSnapshot,
        performedByEmployeeNumberSnapshot: actingEmployee.employeeNumber,

        reason: normalizedReason,
      },
    });

    return {
      employee: updatedEmployee,
      previousStatus: currentStatus,
      revokedAppointmentsCount,
    };
  });
};

const assertFounderAccess = async (employeeId: string): Promise<void> => {
  const employee = await prisma.platformEmployee.findUnique({
    where: { id: employeeId },
    select: { status: true },
  });

  if (!employee || employee.status !== "ACTIVE") {
    throw new AppError("Active platform employee access required.", 403);
  }

  const result = await prisma.$queryRaw<{ isFounder: boolean }[]>`
    SELECT public.is_platform_founder(${employeeId}) AS "isFounder"
  `;

  if (!result[0]?.isFounder) {
    throw new AppError(
      "Only the platform founder can access employee management records.",
      403,
    );
  }
};

export const listPlatformEmployees = async (
  actorEmployeeId: string,
  filters: {
    page: number;
    limit: number;
    status?: EmploymentStatus;
    department?: string;
    search?: string;
  },
) => {
  await assertFounderAccess(actorEmployeeId);

  const { page, limit, status, department, search } = filters;
  const skip = (page - 1) * limit;

  const where: Prisma.PlatformEmployeeWhereInput = {
    ...(status && { status }),
    ...(department && { department }),
    ...(search && {
      OR: [
        { employeeNumber: { contains: search, mode: "insensitive" } },
        { firstNameSnapshot: { contains: search, mode: "insensitive" } },
        { lastNameSnapshot: { contains: search, mode: "insensitive" } },
        { emailSnapshot: { contains: search, mode: "insensitive" } },
      ],
    }),
  };

  const [employees, total] = await prisma.$transaction([
    prisma.platformEmployee.findMany({
      where,
      skip,
      take: limit,
      orderBy: { employeeNumber: "asc" },
      select: {
        id: true,
        employeeNumber: true,
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        emailSnapshot: true,
        department: true,
        jobTitle: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.platformEmployee.count({ where }),
  ]);

  return {
    employees,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getPlatformEmployee = async (
  actorEmployeeId: string,
  targetEmployeeId: string,
) => {
  await assertFounderAccess(actorEmployeeId);

  const employee = await prisma.platformEmployee.findUnique({
    where: { id: targetEmployeeId },
    select: {
      id: true,
      userId: true,
      employeeNumber: true,
      firstNameSnapshot: true,
      lastNameSnapshot: true,
      emailSnapshot: true,
      department: true,
      jobTitle: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!employee) {
    throw new AppError("Platform employee not found.", 404);
  }

  return employee;
};

export const getPlatformEmployeeHistory = async (
  actorEmployeeId: string,
  targetEmployeeId: string,
) => {
  await assertFounderAccess(actorEmployeeId);

  const employee = await prisma.platformEmployee.findUnique({
    where: { id: targetEmployeeId },
    select: { id: true },
  });

  if (!employee) {
    throw new AppError("Platform employee not found.", 404);
  }

  return prisma.employmentHistory.findMany({
    where: { employeeId: targetEmployeeId },
    orderBy: { createdAt: "desc" },
    include: {
      employee: {
        select: {
          employeeNumber: true,
        },
      },
    },
  });
};

export const listPlatformEmployeeAppointments = async (
  actorEmployeeId: string,
  targetEmployeeId: string,
  filters: {
    page: number;
    limit: number;
    status?: "ACTIVE" | "REVOKED";
  },
) => {
  await assertFounderAccess(actorEmployeeId);

  const employee = await prisma.platformEmployee.findUnique({
    where: { id: targetEmployeeId },
    select: { id: true },
  });

  if (!employee) {
    throw new AppError("Platform employee not found.", 404);
  }

  const { page, limit, status } = filters;
  const skip = (page - 1) * limit;

  const where: Prisma.PlatformAppointmentWhereInput = {
    employeeId: targetEmployeeId,
    ...(status && { status }),
  };

  const [appointments, total] = await prisma.$transaction([
    prisma.platformAppointment.findMany({
      where,
      skip,
      take: limit,
      orderBy: { appointedAt: "desc" },
      include: {
        platformRole: {
          select: {
            code: true,
            name: true,
            description: true,
          },
        },
        appointedBy: {
          select: {
            employeeNumber: true,
            firstNameSnapshot: true,
            lastNameSnapshot: true,
            emailSnapshot: true,
          },
        },
        history: {
          orderBy: { createdAt: "desc" },
          include: {
            actor: {
              select: {
                employeeNumber: true,
                firstNameSnapshot: true,
                lastNameSnapshot: true,
                emailSnapshot: true,
              },
            },
          },
        },
      },
    }),
    prisma.platformAppointment.count({ where }),
  ]);

  return {
    appointments,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};
