import { Prisma } from "../../generated/prisma/client";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import {
  PLATFORM_ROLES,
  requirePlatformAuthority,
  type PlatformRoleCode,
} from "../platform/platform-authorization.service";
import type {
  CreateOrganizationEnforcementCaseInput,
  ReassignOrganizationEnforcementCaseInput,
  ResolveOrganizationEnforcementCaseInput,
} from "./organization-enforcement.schema";

const PERIODIC_REVIEW_DAYS = 30;
const CASE_AUTHORIZATION: Record<
  CreateOrganizationEnforcementCaseInput["caseType"],
  PlatformRoleCode[]
> = {
  DISCIPLINARY_ABUSE: [
    PLATFORM_ROLES.TRUST_SAFETY_OFFICER,
    PLATFORM_ROLES.SUPER_ADMIN,
  ],
  DISCIPLINARY_COMPLIANCE: [
    PLATFORM_ROLES.COMPLIANCE_OFFICER,
    PLATFORM_ROLES.SUPER_ADMIN,
  ],
  EMERGENCY_SECURITY: [
    PLATFORM_ROLES.PLATFORM_SECURITY_OFFICER,
    PLATFORM_ROLES.SUPER_ADMIN,
  ],
};

const EMERGENCY_REVIEW_HOURS = 72;

export const createOrganizationEnforcementCase = async (
  organizationId: string,
  actorUserId: string,
  data: CreateOrganizationEnforcementCaseInput,
) => {
  return prisma.$transaction(async (tx) => {
    // Lock the organization to serialize enforcement decisions.
    const lockedOrganizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${organizationId}
      FOR UPDATE
    `;

    if (lockedOrganizations.length === 0) {
      throw new AppError("Organization not found", 404);
    }

    // The platform operator organization is exempt from enforcement.
    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organizationId) {
      throw new AppError(
        "AGTE Official is protected from organization enforcement.",
        403,
      );
    }

    // Resolve and authorize the actor from their authenticated user ID.
    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      CASE_AUTHORIZATION[data.caseType],
    );

    const employee = await tx.platformEmployee.findUnique({
      where: { id: authority.employeeId },
      select: {
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        employeeNumber: true,
      },
    });

    if (!employee) {
      throw new AppError("Acting platform employee not found.", 403);
    }

    const now = new Date();
    const isEmergency = data.caseType === "EMERGENCY_SECURITY";

    const emergencyReviewDeadline = isEmergency
      ? new Date(now.getTime() + EMERGENCY_REVIEW_HOURS * 60 * 60 * 1000)
      : null;

    // Emergency cases activate immediately; ordinary cases await approval.
    const status = isEmergency ? "ACTIVE" : "PENDING_APPROVAL";

    const enforcementCase = await tx.organizationEnforcementCase.create({
      data: {
        organizationId,
        caseType: data.caseType,
        status,
        reason: data.reason,
        evidenceRefs: data.evidenceRefs ? data.evidenceRefs : Prisma.JsonNull,
        initiatedByEmployeeId: authority.employeeId,
        assignedOwnerEmployeeId: authority.employeeId,
        initiatedAt: now,
        startedAt: isEmergency ? now : null,
        emergencyReviewDueAt: emergencyReviewDeadline,
        nextReviewAt: null,
      },
      select: {
        id: true,
        organizationId: true,
        caseType: true,
        status: true,
        assignedOwnerEmployeeId: true,
        reason: true,
        initiatedAt: true,
        startedAt: true,
        nextReviewAt: true,
        createdAt: true,
        emergencyReviewDueAt: true,
      },
    });

    // Activate the organization suspension only for emergency cases.
    if (isEmergency) {
      await tx.organization.updateMany({
        where: {
          id: organizationId,
          suspendedAt: null,
        },
        data: { suspendedAt: now },
      });
    }

    // Append the initial event. Enforcement events are immutable.
    await tx.organizationEnforcementEvent.create({
      data: {
        caseId: enforcementCase.id,
        eventType: isEmergency
          ? "EMERGENCY_SUSPENSION_ACTIVATED"
          : "ENFORCEMENT_CASE_INITIATED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: employee.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          caseType: data.caseType,
          reason: data.reason,
          activationMode: isEmergency
            ? "IMMEDIATE_EMERGENCY_ACTIVATION"
            : "PENDING_INDEPENDENT_APPROVAL",
          emergencyReviewDeadline:
            emergencyReviewDeadline?.toISOString() ?? null,
          evidenceRefs: data.evidenceRefs ?? [],
        },
        createdAt: now,
      },
    });

    return enforcementCase;
  });
};

export const approveOrganizationEnforcementCase = async (
  caseId: string,
  actorUserId: string,
) => {
  return prisma.$transaction(async (tx) => {
    // Resolve the organization before acquiring locks.
    const existingCase = await tx.organizationEnforcementCase.findUnique({
      where: { id: caseId },
      select: { organizationId: true },
    });

    if (!existingCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    // Lock the organization first to serialize enforcement decisions.
    const lockedOrganizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${existingCase.organizationId}
      FOR UPDATE
    `;

    if (lockedOrganizations.length === 0) {
      throw new AppError("Organization not found.", 404);
    }

    // Lock the case and recheck its current state.
    const lockedCases = await tx.$queryRaw<
      { id: string; status: string; initiatedByEmployeeId: string }[]
    >`
      SELECT "id", "status", "initiatedByEmployeeId"
      FROM "OrganizationEnforcementCase"
      WHERE "id" = ${caseId}
      FOR UPDATE
    `;

    const enforcementCase = lockedCases[0];

    if (!enforcementCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    if (enforcementCase.status !== "PENDING_APPROVAL") {
      throw new AppError(
        "Only pending enforcement cases can be approved.",
        409,
      );
    }

    // Determine the permitted approver roles from the case type.
    const caseDetails = await tx.organizationEnforcementCase.findUnique({
      where: { id: caseId },
      select: { caseType: true },
    });

    if (!caseDetails) {
      throw new AppError("Enforcement case not found.", 404);
    }

    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      CASE_AUTHORIZATION[caseDetails.caseType],
    );

    if (authority.employeeId === enforcementCase.initiatedByEmployeeId) {
      throw new AppError(
        "The initiating employee cannot approve their own enforcement case.",
        403,
      );
    }

    const employee = await tx.platformEmployee.findUnique({
      where: { id: authority.employeeId },
      select: {
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        employeeNumber: true,
      },
    });

    if (!employee) {
      throw new AppError("Approving platform employee not found.", 403);
    }

    const now = new Date();
    const nextReviewAt = new Date(
      now.getTime() + PERIODIC_REVIEW_DAYS * 24 * 60 * 60 * 1000,
    );

    const updatedCase = await tx.organizationEnforcementCase.update({
      where: { id: caseId },
      data: {
        status: "ACTIVE",
        approvedByEmployeeId: authority.employeeId,
        approvedAt: now,
        startedAt: now,
        nextReviewAt,
      },
      select: {
        id: true,
        organizationId: true,
        caseType: true,
        status: true,
        approvedAt: true,
        startedAt: true,
        nextReviewAt: true,
      },
    });

    await tx.organization.updateMany({
      where: {
        id: existingCase.organizationId,
        suspendedAt: null,
      },
      data: { suspendedAt: now },
    });

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId,
        eventType: "ENFORCEMENT_CASE_APPROVED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: employee.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          approvalType: "INDEPENDENT_APPROVAL",
          initiatedByEmployeeId: enforcementCase.initiatedByEmployeeId,
          nextReviewAt: nextReviewAt.toISOString(),
        },
        createdAt: now,
      },
    });

    return updatedCase;
  });
};

export const reviewEmergencyOrganizationEnforcementCase = async (
  caseId: string,
  actorUserId: string,
  outcome: "CONFIRMED" | "LIFTED" | "DISMISSED",
) => {
  return prisma.$transaction(async (tx) => {
    // Resolve the organization before acquiring locks.
    const existingCase = await tx.organizationEnforcementCase.findUnique({
      where: { id: caseId },
      select: { organizationId: true },
    });

    if (!existingCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    // Always lock the organization before the case.
    const lockedOrganizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${existingCase.organizationId}
      FOR UPDATE
    `;

    if (lockedOrganizations.length === 0) {
      throw new AppError("Organization not found.", 404);
    }

    // Lock and retrieve the current case state.
    const lockedCases = await tx.$queryRaw<
      {
        id: string;
        caseType: string;
        status: string;
        initiatedByEmployeeId: string;
        emergencyReviewDueAt: Date | null;
        emergencyReviewedAt: Date | null;
      }[]
    >`
      SELECT
        "id",
        "caseType",
        "status",
        "initiatedByEmployeeId",
        "emergencyReviewDueAt",
        "emergencyReviewedAt"
      FROM "OrganizationEnforcementCase"
      WHERE "id" = ${caseId}
      FOR UPDATE
    `;

    const enforcementCase = lockedCases[0];

    if (!enforcementCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    if (enforcementCase.caseType !== "EMERGENCY_SECURITY") {
      throw new AppError(
        "Only emergency security cases require emergency review.",
        409,
      );
    }

    if (enforcementCase.status !== "ACTIVE") {
      throw new AppError(
        "Only active emergency enforcement cases can be reviewed.",
        409,
      );
    }

    if (enforcementCase.emergencyReviewedAt) {
      throw new AppError(
        "This emergency enforcement case has already been reviewed.",
        409,
      );
    }

    const authority = await requirePlatformAuthority(tx, actorUserId, [
      PLATFORM_ROLES.PLATFORM_SECURITY_OFFICER,
      PLATFORM_ROLES.SUPER_ADMIN,
    ]);

    if (authority.employeeId === enforcementCase.initiatedByEmployeeId) {
      throw new AppError(
        "The initiating employee cannot independently review their emergency case.",
        403,
      );
    }

    const employee = await tx.platformEmployee.findUnique({
      where: { id: authority.employeeId },
      select: {
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        employeeNumber: true,
      },
    });

    if (!employee) {
      throw new AppError("Reviewing platform employee not found.", 403);
    }

    const now = new Date();
    const isOverdue =
      enforcementCase.emergencyReviewDueAt !== null &&
      now > enforcementCase.emergencyReviewDueAt;

    const nextReviewAt =
      outcome === "CONFIRMED"
        ? new Date(now.getTime() + PERIODIC_REVIEW_DAYS * 24 * 60 * 60 * 1000)
        : null;

    const updatedCase = await tx.organizationEnforcementCase.update({
      where: { id: caseId },
      data: {
        status: outcome === "CONFIRMED" ? "ACTIVE" : outcome,
        emergencyReviewedAt: now,
        emergencyReviewedByEmployeeId: authority.employeeId,
        emergencyReviewOutcome: outcome,
        nextReviewAt,
      },
      select: {
        id: true,
        organizationId: true,
        caseType: true,
        status: true,
        emergencyReviewDueAt: true,
        emergencyReviewedAt: true,
        emergencyReviewedByEmployeeId: true,
        emergencyReviewOutcome: true,
        nextReviewAt: true,
      },
    });

    // Remove the organization-level suspension only when no other
    // active enforcement case remains.
    if (outcome === "LIFTED" || outcome === "DISMISSED") {
      const remainingActiveCases = await tx.organizationEnforcementCase.count({
        where: {
          organizationId: existingCase.organizationId,
          status: "ACTIVE",
        },
      });

      if (remainingActiveCases === 0) {
        await tx.organization.update({
          where: { id: existingCase.organizationId },
          data: { suspendedAt: null },
        });
      }
    }

    // Append the independent review event; never modify prior events.
    await tx.organizationEnforcementEvent.create({
      data: {
        caseId,
        eventType: "EMERGENCY_REVIEW_COMPLETED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: employee.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          outcome,
          initiatedByEmployeeId: enforcementCase.initiatedByEmployeeId,
          emergencyReviewDueAt:
            enforcementCase.emergencyReviewDueAt?.toISOString() ?? null,
          reviewedAt: now.toISOString(),
          overdue: isOverdue,
          nextReviewAt: nextReviewAt?.toISOString() ?? null,
        },
        createdAt: now,
      },
    });

    return updatedCase;
  });
};

export const reassignOrganizationEnforcementCase = async (
  caseId: string,
  actorUserId: string,
  data: ReassignOrganizationEnforcementCaseInput,
) => {
  return prisma.$transaction(async (tx) => {
    const existingCase = await tx.organizationEnforcementCase.findUnique({
      where: { id: caseId },
      select: { organizationId: true },
    });

    if (!existingCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    const lockedOrganizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${existingCase.organizationId}
      FOR UPDATE
    `;

    if (lockedOrganizations.length === 0) {
      throw new AppError("Organization not found.", 404);
    }

    const lockedCases = await tx.$queryRaw<
      {
        id: string;
        caseType: string;
        status: string;
        initiatedByEmployeeId: string;
        assignedOwnerEmployeeId: string;
        approvedByEmployeeId: string | null;
      }[]
    >`
      SELECT
        "id",
        "caseType",
        "status",
        "initiatedByEmployeeId",
        "assignedOwnerEmployeeId",
        "approvedByEmployeeId"
      FROM "OrganizationEnforcementCase"
      WHERE "id" = ${caseId}
      FOR UPDATE
    `;

    const enforcementCase = lockedCases[0];

    if (!enforcementCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    if (enforcementCase.caseType === "EMERGENCY_SECURITY") {
      throw new AppError(
        "Emergency enforcement cases cannot be reassigned.",
        409,
      );
    }

    if (
      enforcementCase.status !== "PENDING_APPROVAL" &&
      enforcementCase.status !== "ACTIVE"
    ) {
      throw new AppError(
        "Only pending or active enforcement cases can be reassigned.",
        409,
      );
    }

    const authority = await requirePlatformAuthority(tx, actorUserId, [
      PLATFORM_ROLES.SUPER_ADMIN,
    ]);

    if (
      data.employeeId === enforcementCase.initiatedByEmployeeId ||
      data.employeeId === enforcementCase.approvedByEmployeeId
    ) {
      throw new AppError(
        "The original initiator or approver cannot be assigned as the replacement owner.",
        409,
      );
    }

    const targetEmployee = await tx.platformEmployee.findUnique({
      where: { id: data.employeeId },
      select: {
        id: true,
        status: true,
        user: { select: { isActive: true } },
        appointments: {
          where: { status: "ACTIVE" },
          select: { platformRole: { select: { code: true } } },
        },
      },
    });

    if (
      !targetEmployee ||
      targetEmployee.status !== "ACTIVE" ||
      !targetEmployee.user?.isActive
    ) {
      throw new AppError(
        "The replacement owner must have active platform employment and an active user account.",
        409,
      );
    }

    const permittedRoles =
      CASE_AUTHORIZATION[
        enforcementCase.caseType as CreateOrganizationEnforcementCaseInput["caseType"]
      ];

    const targetRoles = targetEmployee.appointments
      .map((appointment) => appointment.platformRole.code)
      .filter((role) => permittedRoles.includes(role as PlatformRoleCode));

    if (targetRoles.length === 0) {
      throw new AppError(
        "The replacement owner does not have an active appointment authorized for this case type.",
        409,
      );
    }

    const [actor, previousOwner] = await Promise.all([
      tx.platformEmployee.findUnique({
        where: { id: authority.employeeId },
        select: {
          firstNameSnapshot: true,
          lastNameSnapshot: true,
          employeeNumber: true,
        },
      }),
      tx.platformEmployee.findUnique({
        where: { id: enforcementCase.assignedOwnerEmployeeId },
        select: {
          firstNameSnapshot: true,
          lastNameSnapshot: true,
          employeeNumber: true,
        },
      }),
    ]);

    if (!actor || !previousOwner) {
      throw new AppError("Platform employee record not found.", 404);
    }

    const now = new Date();

    const updatedCase = await tx.organizationEnforcementCase.update({
      where: { id: caseId },
      data: {
        assignedOwnerEmployeeId: targetEmployee.id,
        updatedAt: now,
      },
      select: {
        id: true,
        organizationId: true,
        caseType: true,
        status: true,
        initiatedByEmployeeId: true,
        assignedOwnerEmployeeId: true,
        approvedByEmployeeId: true,
        updatedAt: true,
      },
    });

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId,
        eventType: "ENFORCEMENT_CASE_REASSIGNED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${actor.firstNameSnapshot} ${actor.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: actor.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          previousOwnerEmployeeId: enforcementCase.assignedOwnerEmployeeId,
          previousOwnerEmployeeNumber: previousOwner.employeeNumber,
          newOwnerEmployeeId: targetEmployee.id,
          reason: data.reason,
          assignedAt: now.toISOString(),
        },
        createdAt: now,
      },
    });

    return updatedCase;
  });
};

export const resolveOrganizationEnforcementCase = async (
  caseId: string,
  actorUserId: string,
  data: ResolveOrganizationEnforcementCaseInput,
) => {
  return prisma.$transaction(async (tx) => {
    const existingCase = await tx.organizationEnforcementCase.findUnique({
      where: { id: caseId },
      select: { organizationId: true },
    });

    if (!existingCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    const lockedOrganizations = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id"
      FROM "Organization"
      WHERE "id" = ${existingCase.organizationId}
      FOR UPDATE
    `;

    if (lockedOrganizations.length === 0) {
      throw new AppError("Organization not found.", 404);
    }

    const lockedCases = await tx.$queryRaw<
      {
        id: string;
        caseType: string;
        status: string;
        initiatedByEmployeeId: string;
        assignedOwnerEmployeeId: string;
        approvedByEmployeeId: string | null;
      }[]
    >`
      SELECT
        "id",
        "caseType",
        "status",
        "initiatedByEmployeeId",
        "assignedOwnerEmployeeId",
        "approvedByEmployeeId"
      FROM "OrganizationEnforcementCase"
      WHERE "id" = ${caseId}
      FOR UPDATE
    `;

    const enforcementCase = lockedCases[0];

    if (!enforcementCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    if (enforcementCase.caseType === "EMERGENCY_SECURITY") {
      throw new AppError(
        "Emergency cases must be resolved through the emergency review process.",
        409,
      );
    }

    if (enforcementCase.status !== "ACTIVE") {
      throw new AppError(
        "Only active ordinary enforcement cases can be resolved.",
        409,
      );
    }

    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      CASE_AUTHORIZATION[
        enforcementCase.caseType as CreateOrganizationEnforcementCaseInput["caseType"]
      ],
    );

    if (authority.employeeId !== enforcementCase.assignedOwnerEmployeeId) {
      throw new AppError(
        "Only the currently assigned case owner may resolve this enforcement case.",
        403,
      );
    }

    const employee = await tx.platformEmployee.findUnique({
      where: { id: authority.employeeId },
      select: {
        firstNameSnapshot: true,
        lastNameSnapshot: true,
        employeeNumber: true,
      },
    });

    if (!employee) {
      throw new AppError("Resolving platform employee not found.", 403);
    }

    const now = new Date();

    const updatedCase = await tx.organizationEnforcementCase.update({
      where: { id: caseId },
      data: {
        status: data.outcome,
        nextReviewAt: null,
        updatedAt: now,
      },
      select: {
        id: true,
        organizationId: true,
        caseType: true,
        status: true,
        initiatedByEmployeeId: true,
        assignedOwnerEmployeeId: true,
        approvedByEmployeeId: true,
        updatedAt: true,
      },
    });

    const remainingActiveCases = await tx.organizationEnforcementCase.count({
      where: {
        organizationId: existingCase.organizationId,
        status: "ACTIVE",
      },
    });

    if (remainingActiveCases === 0) {
      await tx.organization.update({
        where: { id: existingCase.organizationId },
        data: { suspendedAt: null },
      });
    }

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId,
        eventType: "ENFORCEMENT_CASE_RESOLVED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
        actorEmployeeNumberSnapshot: employee.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          outcome: data.outcome,
          reason: data.reason,
          initiatedByEmployeeId: enforcementCase.initiatedByEmployeeId,
          assignedOwnerEmployeeId: enforcementCase.assignedOwnerEmployeeId,
          approvedByEmployeeId: enforcementCase.approvedByEmployeeId,
          resolvedAt: now.toISOString(),
        },
        createdAt: now,
      },
    });

    return updatedCase;
  });
};
