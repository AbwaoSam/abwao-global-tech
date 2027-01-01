import type { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../common/errors/app-error";

type TransactionClient = Prisma.TransactionClient;

type PlatformAuthorityRow = {
  employee_id: string;
  user_id: string;
  roles: string[];
};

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

  const authorityRows = await tx.$queryRaw<PlatformAuthorityRow[]>`
    SELECT employee_id, user_id, roles
    FROM public.get_platform_authority(${userId})
  `;

  const employee = authorityRows[0];

  if (!employee) {
    throw new AppError(
      "Active platform employment and an active user account are required.",
      403,
    );
  }

  const authorizedRoles = employee.roles.filter(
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
    employeeId: employee.employee_id,
    userId: employee.user_id,
    roles: authorizedRoles,
  };
};
