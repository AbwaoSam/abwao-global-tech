import prisma from "../../config/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";
import { acquireMembershipMutationLock } from "../organizations/membership-mutation-lock";
import { getFounderPrisma } from "../../config/founder-prisma";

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

type LockedUser = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  emailVerified: boolean;
  isActive: boolean;
};

const lockUsers = async (
  tx: TransactionClient,
  userIds: string[],
): Promise<Map<string, LockedUser>> => {
  const uniqueIds = [...new Set(userIds)].sort();
  const users = new Map<string, LockedUser>();

  for (const userId of uniqueIds) {
    const rows = await tx.$queryRaw<LockedUser[]>`
      SELECT
        "id",
        "firstName",
        "lastName",
        "email",
        "emailVerified",
        "isActive"
      FROM "User"
      WHERE "id" = ${userId}
      FOR UPDATE
    `;

    if (rows.length > 0) {
      users.set(userId, rows[0]);
    }
  }

  return users;
};

const lockMemberships = async (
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
  const result = await tx.$queryRaw<{ isFounder: boolean }[]>`
    SELECT public.is_platform_founder(${employeeId}) AS "isFounder"
  `;

  if (!result[0]?.isFounder) {
    throw new AppError(
      "Only the platform founder can perform this action.",
      403,
    );
  }
};

export const createPlatformEmployee = async (
  actorEmployeeId: string,
  actorUserId: string,
  input: {
    userId: string;
    department: string;
    jobTitle: string;
    reason: string;
  },
) => {
  const normalizedReason = requireReason(input.reason);

  return getFounderPrisma().$transaction(async (tx) => {
    // 1. Serialize membership mutations.
    await acquireMembershipMutationLock(tx);

    // 2. Resolve and lock the AGTE Official organization.
    const configuration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (!configuration) {
      throw new AppError("Platform configuration was not found.", 500);
    }

    const organizationRows = await tx.$queryRaw<
      { id: string; archivedAt: Date | null }[]
    >`
      SELECT "id", "archivedAt"
      FROM "Organization"
      WHERE "id" = ${configuration.operatorOrganizationId}
      FOR UPDATE
    `;

    const organization = organizationRows[0];

    if (!organization || organization.archivedAt !== null) {
      throw new AppError("The AGTE Official organization is unavailable.", 409);
    }

    // 3. Lock actor and candidate User rows in sorted order.
    const lockedUsers = await lockUsers(tx, [actorUserId, input.userId]);

    const actorUser = lockedUsers.get(actorUserId);
    const candidate = lockedUsers.get(input.userId);

    if (!actorUser || !actorUser.isActive || !actorUser.emailVerified) {
      throw new AppError("Active, verified founder account required.", 403);
    }

    if (!candidate) {
      throw new AppError("Candidate user account was not found.", 404);
    }

    if (!candidate.isActive || !candidate.emailVerified) {
      throw new AppError(
        "The candidate must have an active, email-verified account.",
        409,
      );
    }

    // 4. Lock both Membership rows in sorted order.
    const memberships = await lockMemberships(tx, organization.id, [
      actorUserId,
      input.userId,
    ]);

    if (!memberships.has(actorUserId)) {
      throw new AppError(
        "The founder must be an active member of AGTE Official.",
        403,
      );
    }

    if (!memberships.has(input.userId)) {
      throw new AppError(
        "The candidate must first become an active member of AGTE Official.",
        409,
      );
    }

    // 5. Lock and verify the acting employee.
    const lockedEmployees = await lockEmployees(tx, [actorEmployeeId]);
    const actor = lockedEmployees.get(actorEmployeeId);

    if (!actor || actor.status !== "ACTIVE") {
      throw new AppError("Active founder employment required.", 403);
    }

    const actingEmployee = await tx.platformEmployee.findUnique({
      where: { id: actorEmployeeId },
      select: {
        userId: true,
        employeeNumber: true,
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        emailSnapshot: true,
      },
    });

    if (!actingEmployee || actingEmployee.userId !== actorUserId) {
      throw new AppError("Invalid acting employee account.", 403);
    }

    await assertFounderAuthority(tx, actorEmployeeId);

    // 6. Reject duplicate employee registration.
    const existingEmployee = await tx.platformEmployee.findUnique({
      where: { userId: input.userId },
      select: { id: true },
    });

    if (existingEmployee) {
      throw new AppError(
        "This user is already registered as a platform employee.",
        409,
      );
    }

    // 7. Create employee and initial employment history atomically.
    const employee = await tx.platformEmployee.create({
      data: {
        userId: candidate.id,
        firstNameSnapshot: candidate.firstName,
        lastNameSnapshot: candidate.lastName,
        emailSnapshot: candidate.email,
        department: input.department,
        jobTitle: input.jobTitle,
        status: "ACTIVE",
      },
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
      },
    });

    await tx.employmentHistory.create({
      data: {
        employeeId: employee.id,
        changeType: "HIRED",

        employeeNumberSnapshot: employee.employeeNumber,
        firstNameSnapshot: employee.firstNameSnapshot,
        lastNameSnapshot: employee.lastNameSnapshot,
        emailSnapshot: employee.emailSnapshot,

        previousStatus: null,
        newStatus: "ACTIVE",

        previousDepartment: null,
        newDepartment: employee.department,

        previousJobTitle: null,
        newJobTitle: employee.jobTitle,

        performedByNameSnapshot: `${actingEmployee.firstNameSnapshot} ${actingEmployee.lastNameSnapshot}`,
        performedByEmailSnapshot: actingEmployee.emailSnapshot,
        performedByEmployeeNumberSnapshot: actingEmployee.employeeNumber,

        reason: normalizedReason,
      },
    });

    return employee;
  });
};

export const changePlatformEmployeeStatus = async (
  actorEmployeeId: string,
  targetEmployeeId: string,
  newStatus: EmploymentStatus,
  reason: string,
) => {
  const normalizedReason = requireReason(reason);

  return getFounderPrisma().$transaction(async (tx) => {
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

  const founderPrisma = getFounderPrisma();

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

  const [employees, total] = await founderPrisma.$transaction([
    founderPrisma.platformEmployee.findMany({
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
    founderPrisma.platformEmployee.count({ where }),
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

  const founderPrisma = getFounderPrisma();

  const employee = await founderPrisma.platformEmployee.findUnique({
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

  const founderPrisma = getFounderPrisma();

  const employee = await founderPrisma.platformEmployee.findUnique({
    where: { id: targetEmployeeId },
    select: { id: true },
  });

  if (!employee) {
    throw new AppError("Platform employee not found.", 404);
  }

  return founderPrisma.employmentHistory.findMany({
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

  const founderPrisma = getFounderPrisma();

  const employee = await founderPrisma.platformEmployee.findUnique({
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

  const [appointments, total] = await founderPrisma.$transaction([
    founderPrisma.platformAppointment.findMany({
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
    founderPrisma.platformAppointment.count({ where }),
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
