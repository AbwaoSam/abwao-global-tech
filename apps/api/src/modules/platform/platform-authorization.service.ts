import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";

type TransactionClient = Prisma.TransactionClient;

export const PLATFORM_ROLES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  TRUST_SAFETY_OFFICER: "TRUST_SAFETY_OFFICER",
  COMPLIANCE_OFFICER: "COMPLIANCE_OFFICER",
  PLATFORM_SECURITY_OFFICER: "PLATFORM_SECURITY_OFFICER",
} as const;

export type PlatformRoleCode =
  (typeof PLATFORM_ROLES)[keyof typeof PLATFORM_ROLES];

const PLATFORM_ROLE_CODES = Object.values(PLATFORM_ROLES);

export type PlatformAuthority = {
  employeeId: string;
  userId: string;
  roles: PlatformRoleCode[];
};

export const requirePlatformAuthority = async (
  tx: TransactionClient,
  userId: string,
  permittedRoles: readonly PlatformRoleCode[],
): Promise<PlatformAuthority> => {
  if (permittedRoles.length === 0) {
    throw new Error("At least one permitted platform role is required.");
  }

  const employee = await tx.platformEmployee.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      status: true,
      user: {
        select: {
          isActive: true,
        },
      },
      appointments: {
        where: { status: "ACTIVE" },
        select: {
          platformRole: {
            select: {
              code: true,
            },
          },
        },
      },
    },
  });

  if (!employee || employee.status !== "ACTIVE") {
    throw new AppError("Active platform employment is required.", 403);
  }

  if (!employee.user.isActive) {
    throw new AppError("An active user account is required.", 403);
  }

  const activeRoles = employee.appointments.map(
    (appointment) => appointment.platformRole.code,
  );

  const authorizedRoles = activeRoles.filter(
    (role): role is PlatformRoleCode =>
      PLATFORM_ROLE_CODES.includes(role as PlatformRoleCode) &&
      permittedRoles.includes(role as PlatformRoleCode),
  );

  if (authorizedRoles.length === 0) {
    throw new AppError(
      "You do not have the required platform authority for this action.",
      403,
    );
  }

  return {
    employeeId: employee.id,
    userId: employee.userId,
    roles: authorizedRoles,
  };
};
