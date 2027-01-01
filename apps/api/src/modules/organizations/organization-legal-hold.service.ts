import type { Prisma } from "../../generated/prisma/client";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import {
  PLATFORM_ROLES,
  requirePlatformAuthority,
} from "../platform/platform-authorization.service";
import { acquireMembershipMutationLock } from "./membership-mutation-lock";
import type {
  CreateOrganizationLegalHoldInput,
  ListOrganizationLegalHoldsInput,
  ReleaseOrganizationLegalHoldInput,
} from "./organization-legal-hold.schema";

const LEGAL_HOLD_WRITE_ROLES = [
  PLATFORM_ROLES.COMPLIANCE_OFFICER,
  PLATFORM_ROLES.SUPER_ADMIN,
] as const;

const getPagination = (page: number, pageSize: number) => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});

const requireActivePlatformEmployee = async (
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<string> => {
  const employees = await tx.$queryRaw<{ employee_id: string }[]>`
    SELECT employee_id
    FROM public.get_platform_authority(${userId})
    LIMIT 1
  `;

  const employee = employees[0];

  if (!employee) {
    throw new AppError(
      "Active platform employment and an active user account are required.",
      403,
    );
  }

  return employee.employee_id;
};

const lockOrganization = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
) => {
  const organizations = await tx.$queryRaw<
    { id: string; terminatedAt: Date | null }[]
  >`
    SELECT "id", "terminatedAt"
    FROM "Organization"
    WHERE "id" = ${organizationId}
    FOR UPDATE
  `;

  const organization = organizations[0];

  if (!organization) {
    throw new AppError("Organization not found.", 404);
  }

  return organization;
};

const ensureOrganizationIsNotOperator = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
) => {
  const configuration = await tx.platformConfiguration.findUnique({
    where: { id: "platform" },
    select: { operatorOrganizationId: true },
  });

  if (configuration?.operatorOrganizationId === organizationId) {
    throw new AppError(
      "AGTE Official is protected from organization legal-hold operations.",
      403,
    );
  }
};

const getEmployeeSnapshot = async (
  tx: Prisma.TransactionClient,
  employeeId: string,
) => {
  const employee = await tx.platformEmployee.findUnique({
    where: { id: employeeId },
    select: {
      firstNameSnapshot: true,
      lastNameSnapshot: true,
      employeeNumber: true,
    },
  });

  if (!employee) {
    throw new AppError("Acting platform employee not found.", 403);
  }

  return employee;
};

export const placeOrganizationLegalHold = async (
  organizationId: string,
  actorUserId: string,
  data: CreateOrganizationLegalHoldInput,
) => {
  return prisma.$transaction(async (tx) => {
    // Match the lock order used by organization deletion operations.
    await acquireMembershipMutationLock(tx);

    const organization = await lockOrganization(tx, organizationId);

    if (organization.terminatedAt) {
      throw new AppError(
        "A legal hold cannot be placed on a permanently terminated organization.",
        409,
      );
    }

    await ensureOrganizationIsNotOperator(tx, organizationId);

    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      LEGAL_HOLD_WRITE_ROLES,
    );

    const employee = await getEmployeeSnapshot(tx, authority.employeeId);
    const now = new Date();

    const legalHold = await tx.organizationLegalHold.create({
      data: {
        organizationId,
        status: "ACTIVE",
        matterReference: data.matterReference,
        reason: data.reason,
        placedByEmployeeId: authority.employeeId,
        placedAt: now,
      },
      select: {
        id: true,
        organizationId: true,
        status: true,
        matterReference: true,
        reason: true,
        placedByEmployeeId: true,
        placedAt: true,
        releasedByEmployeeId: true,
        releasedAt: true,
        releaseReason: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.organizationLegalHoldEvent.create({
      data: {
        legalHoldId: legalHold.id,
        eventType: "PLACED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: employee.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        reason: data.reason,
        createdAt: now,
      },
    });

    return legalHold;
  });
};

export const listOrganizationLegalHolds = async (
  userId: string,
  filters: ListOrganizationLegalHoldsInput,
) => {
  return prisma.$transaction(async (tx) => {
    // Reads are available to every active platform employee, including
    // employees who currently have no active platform appointment.
    await requireActivePlatformEmployee(tx, userId);

    const where: Prisma.OrganizationLegalHoldWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.organizationId
        ? { organizationId: filters.organizationId }
        : {}),
    };

    const pagination = getPagination(filters.page, filters.pageSize);

    const [legalHolds, total] = await Promise.all([
      tx.organizationLegalHold.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy: [{ placedAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          organizationId: true,
          status: true,
          matterReference: true,
          reason: true,
          placedByEmployeeId: true,
          placedAt: true,
          releasedByEmployeeId: true,
          releasedAt: true,
          releaseReason: true,
          createdAt: true,
          updatedAt: true,
          organization: {
            select: {
              id: true,
              name: true,
            },
          },
          events: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              eventType: true,
              actorEmployeeId: true,
              actorNameSnapshot: true,
              actorEmployeeNumberSnapshot: true,
              authorityRoleSnapshot: true,
              reason: true,
              createdAt: true,
            },
          },
        },
      }),
      tx.organizationLegalHold.count({ where }),
    ]);

    return {
      legalHolds,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    };
  });
};

export const getOrganizationLegalHold = async (
  userId: string,
  legalHoldId: string,
) => {
  return prisma.$transaction(async (tx) => {
    await requireActivePlatformEmployee(tx, userId);

    const legalHold = await tx.organizationLegalHold.findUnique({
      where: { id: legalHoldId },
      select: {
        id: true,
        organizationId: true,
        status: true,
        matterReference: true,
        reason: true,
        placedByEmployeeId: true,
        placedAt: true,
        releasedByEmployeeId: true,
        releasedAt: true,
        releaseReason: true,
        createdAt: true,
        updatedAt: true,
        organization: {
          select: {
            id: true,
            name: true,
            archivedAt: true,
            suspendedAt: true,
            terminatedAt: true,
          },
        },
        events: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            legalHoldId: true,
            eventType: true,
            actorEmployeeId: true,
            actorNameSnapshot: true,
            actorEmployeeNumberSnapshot: true,
            authorityRoleSnapshot: true,
            reason: true,
            createdAt: true,
          },
        },
      },
    });

    if (!legalHold) {
      throw new AppError("Organization legal hold not found.", 404);
    }

    return legalHold;
  });
};

export const releaseOrganizationLegalHold = async (
  legalHoldId: string,
  actorUserId: string,
  data: ReleaseOrganizationLegalHoldInput,
) => {
  return prisma.$transaction(async (tx) => {
    // organizationId is immutable after creation. Read it first to establish
    // the required advisory-lock -> organization-row -> hold-row lock order.
    const initialHold = await tx.organizationLegalHold.findUnique({
      where: { id: legalHoldId },
      select: { organizationId: true },
    });

    if (!initialHold) {
      throw new AppError("Organization legal hold not found.", 404);
    }

    await acquireMembershipMutationLock(tx);

    // Existing holds on terminated organizations remain releasable.
    await lockOrganization(tx, initialHold.organizationId);
    await ensureOrganizationIsNotOperator(tx, initialHold.organizationId);

    const lockedHolds = await tx.$queryRaw<
      {
        id: string;
        organizationId: string;
        status: "ACTIVE" | "RELEASED";
        placedByEmployeeId: string;
      }[]
    >`
      SELECT "id", "organizationId", "status", "placedByEmployeeId"
      FROM "OrganizationLegalHold"
      WHERE "id" = ${legalHoldId}
      FOR UPDATE
    `;

    const lockedHold = lockedHolds[0];

    if (!lockedHold) {
      throw new AppError("Organization legal hold not found.", 404);
    }

    if (lockedHold.organizationId !== initialHold.organizationId) {
      throw new AppError(
        "The legal hold organization changed unexpectedly.",
        409,
      );
    }

    if (lockedHold.status !== "ACTIVE") {
      throw new AppError("This legal hold has already been released.", 409);
    }

    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      LEGAL_HOLD_WRITE_ROLES,
    );

    if (lockedHold.placedByEmployeeId === authority.employeeId) {
      throw new AppError(
        "The employee who placed a legal hold cannot release that same hold.",
        403,
      );
    }

    const employee = await getEmployeeSnapshot(tx, authority.employeeId);
    const now = new Date();

    const releasedHold = await tx.organizationLegalHold.update({
      where: { id: legalHoldId },
      data: {
        status: "RELEASED",
        releasedByEmployeeId: authority.employeeId,
        releasedAt: now,
        releaseReason: data.reason,
      },
      select: {
        id: true,
        organizationId: true,
        status: true,
        matterReference: true,
        reason: true,
        placedByEmployeeId: true,
        placedAt: true,
        releasedByEmployeeId: true,
        releasedAt: true,
        releaseReason: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.organizationLegalHoldEvent.create({
      data: {
        legalHoldId,
        eventType: "RELEASED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: employee.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        reason: data.reason,
        createdAt: now,
      },
    });

    return releasedHold;
  });
};
