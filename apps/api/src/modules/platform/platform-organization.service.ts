import type { Prisma } from "../../generated/prisma/client";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import {
  PLATFORM_ROLES,
  requirePlatformAuthority,
  type PlatformRoleCode,
} from "./platform-authorization.service";
import type {
  ListPlatformOrganizationsInput,
  ListPlatformOrganizationMembershipsInput,
  ListPlatformOrganizationEnforcementCasesInput,
} from "./platform-organization.schema";

const ALL_PLATFORM_ROLES = Object.values(PLATFORM_ROLES);

const ENFORCEMENT_CASE_TYPES = [
  "DISCIPLINARY_ABUSE",
  "DISCIPLINARY_COMPLIANCE",
  "EMERGENCY_SECURITY",
] as const;

const CASE_ROLE_ACCESS: Record<string, readonly PlatformRoleCode[]> = {
  DISCIPLINARY_ABUSE: [
    PLATFORM_ROLES.SUPER_ADMIN,
    PLATFORM_ROLES.TRUST_SAFETY_OFFICER,
  ],
  DISCIPLINARY_COMPLIANCE: [
    PLATFORM_ROLES.SUPER_ADMIN,
    PLATFORM_ROLES.COMPLIANCE_OFFICER,
  ],
  EMERGENCY_SECURITY: [
    PLATFORM_ROLES.SUPER_ADMIN,
    PLATFORM_ROLES.PLATFORM_SECURITY_OFFICER,
  ],
};

const getAccessibleCaseTypes = (roles: PlatformRoleCode[]) => {
  if (roles.includes(PLATFORM_ROLES.SUPER_ADMIN)) {
    return [...ENFORCEMENT_CASE_TYPES];
  }

  return ENFORCEMENT_CASE_TYPES.filter((caseType) =>
    CASE_ROLE_ACCESS[caseType].some((role) => roles.includes(role)),
  );
};

const getPagination = (page: number, pageSize: number) => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});

export const listPlatformOrganizations = async (
  userId: string,
  filters: ListPlatformOrganizationsInput,
) => {
  return prisma.$transaction(async (tx) => {
    const authority = await requirePlatformAuthority(
      tx,
      userId,
      ALL_PLATFORM_ROLES,
    );
    const accessibleCaseTypes = getAccessibleCaseTypes(authority.roles);

    const where: Prisma.OrganizationWhereInput = {
      ...(filters.search
        ? {
            name: {
              contains: filters.search,
              mode: "insensitive",
            },
          }
        : {}),
      ...(filters.archived !== undefined
        ? {
            archivedAt: filters.archived === "true" ? { not: null } : null,
          }
        : {}),
      ...(filters.suspended !== undefined
        ? {
            suspendedAt: filters.suspended === "true" ? { not: null } : null,
          }
        : {}),
      ...(filters.terminated !== undefined
        ? {
            terminatedAt: filters.terminated === "true" ? { not: null } : null,
          }
        : {}),
    };

    const pagination = getPagination(filters.page, filters.pageSize);

    const [organizations, total] = await Promise.all([
      tx.organization.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          description: true,
          createdAt: true,
          updatedAt: true,
          archivedAt: true,
          suspendedAt: true,
          terminatedAt: true,
          _count: {
            select: {
              memberships: true,
              invitations: true,
              enforcementCases: {
                where: { caseType: { in: accessibleCaseTypes } },
              },
            },
          },
        },
      }),
      tx.organization.count({ where }),
    ]);

    return {
      organizations,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    };
  });
};

export const getPlatformOrganization = async (
  userId: string,
  organizationId: string,
) => {
  return prisma.$transaction(async (tx) => {
    const authority = await requirePlatformAuthority(
      tx,
      userId,
      ALL_PLATFORM_ROLES,
    );
    const accessibleCaseTypes = getAccessibleCaseTypes(authority.roles);

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
        suspendedAt: true,
        terminatedAt: true,
        _count: {
          select: {
            memberships: true,
            invitations: true,
            enforcementCases: {
              where: { caseType: { in: accessibleCaseTypes } },
            },
          },
        },
      },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    return organization;
  });
};

export const listPlatformOrganizationMemberships = async (
  userId: string,
  organizationId: string,
  filters: ListPlatformOrganizationMembershipsInput,
) => {
  return prisma.$transaction(async (tx) => {
    await requirePlatformAuthority(tx, userId, ALL_PLATFORM_ROLES);

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    const where: Prisma.MembershipWhereInput = {
      organizationId,
    };

    const pagination = getPagination(filters.page, filters.pageSize);

    const [memberships, total] = await Promise.all([
      tx.membership.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          userId: true,
          organizationId: true,
          role: true,
          createdAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
      tx.membership.count({ where }),
    ]);

    return {
      memberships: memberships.map(({ user, ...membership }) => ({
        ...membership,
        firstName: user.firstName,
        lastName: user.lastName,
      })),
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    };
  });
};

export const listPlatformOrganizationEnforcementCases = async (
  userId: string,
  organizationId: string,
  filters: ListPlatformOrganizationEnforcementCasesInput,
) => {
  return prisma.$transaction(async (tx) => {
    const authority = await requirePlatformAuthority(
      tx,
      userId,
      ALL_PLATFORM_ROLES,
    );

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });

    if (!organization) {
      throw new AppError("Organization not found", 404);
    }

    const accessibleCaseTypes = getAccessibleCaseTypes(authority.roles);

    const where: Prisma.OrganizationEnforcementCaseWhereInput = {
      organizationId,
      caseType: {
        in: accessibleCaseTypes,
      },
      ...(filters.caseType
        ? {
            caseType: {
              in: accessibleCaseTypes.filter(
                (caseType) => caseType === filters.caseType,
              ),
            },
          }
        : {}),
    };

    const pagination = getPagination(filters.page, filters.pageSize);

    const [cases, total] = await Promise.all([
      tx.organizationEnforcementCase.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: [{ initiatedAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          organizationId: true,
          caseType: true,
          status: true,
          reason: true,
          initiatedByEmployeeId: true,
          assignedOwnerEmployeeId: true,
          approvedByEmployeeId: true,
          initiatedAt: true,
          approvedAt: true,
          startedAt: true,
          endsAt: true,
          nextReviewAt: true,
          createdAt: true,
          updatedAt: true,
          emergencyReviewDueAt: true,
          emergencyReviewedAt: true,
          emergencyReviewedByEmployeeId: true,
          emergencyReviewOutcome: true,
        },
      }),
      tx.organizationEnforcementCase.count({ where }),
    ]);

    return {
      cases,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    };
  });
};
