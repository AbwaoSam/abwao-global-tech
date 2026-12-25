import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import prisma from "../../config/prisma";
import { AppError } from "../../common/errors/app-error";
import {
  PLATFORM_ROLES,
  requirePlatformAuthority,
  type PlatformRoleCode,
} from "../platform/platform-authorization.service";
import type {
  InitiateOrganizationTerminationProposalInput,
  ReviewOrganizationTerminationProposalInput,
  ExecuteOrganizationTerminationInput,
} from "./organization-enforcement.schema";

const RESPONSE_PERIOD_DAYS = 14;
const CONFIRMATION_EXPIRY_MINUTES = 10;

const ALL_PLATFORM_ROLES = Object.values(
  PLATFORM_ROLES,
) as PlatformRoleCode[];

const lockOrganization = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
) => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "Organization"
    WHERE "id" = ${organizationId}
    FOR UPDATE
  `;

  if (rows.length === 0) {
    throw new AppError("Organization not found.", 404);
  }
};

const getActorSnapshot = async (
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

  return {
    name: `${employee.firstNameSnapshot} ${employee.lastNameSnapshot}`,
    employeeNumber: employee.employeeNumber,
  };
};

export const initiateOrganizationTerminationProposal = async (
  caseId: string,
  actorUserId: string,
  data: InitiateOrganizationTerminationProposalInput,
) => {
  return prisma.$transaction(async (tx) => {
    // Resolve the organization, then acquire locks in organization-first order.
    const initialCase = await tx.organizationEnforcementCase.findUnique({
      where: { id: caseId },
      select: { organizationId: true },
    });

    if (!initialCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    await lockOrganization(tx, initialCase.organizationId);

    const organization = await tx.organization.findUnique({
      where: { id: initialCase.organizationId },
      select: {
        id: true,
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization) {
      throw new AppError("Organization not found.", 404);
    }

    if (organization.terminatedAt) {
      throw new AppError("Organization has already been terminated.", 409);
    }

    if (!organization.suspendedAt) {
      throw new AppError(
        "An organization must be suspended before termination can be proposed.",
        409,
      );
    }

    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organization.id) {
      throw new AppError(
        "AGTE Official is protected from organization termination.",
        403,
      );
    }

    const lockedCases = await tx.$queryRaw<
      {
        id: string;
        status: string;
        initiatedByEmployeeId: string;
        approvedByEmployeeId: string | null;
        approvedAt: Date | null;
      }[]
    >`
      SELECT
        "id",
        "status",
        "initiatedByEmployeeId",
        "approvedByEmployeeId",
        "approvedAt"
      FROM "OrganizationEnforcementCase"
      WHERE "id" = ${caseId}
      FOR UPDATE
    `;

    const enforcementCase = lockedCases[0];

    if (!enforcementCase) {
      throw new AppError("Enforcement case not found.", 404);
    }

    if (
      enforcementCase.status !== "ACTIVE" ||
      !enforcementCase.approvedByEmployeeId ||
      !enforcementCase.approvedAt
    ) {
      throw new AppError(
        "Termination requires an active enforcement case with recorded independent approval.",
        409,
      );
    }


    const existingProposal =
      await tx.organizationTerminationProposal.findFirst({
        where: {
          enforcementCaseId: caseId,
          status: {
            in: ["PENDING_APPROVAL", "RESPONSE_PERIOD"],
          },
        },
        select: { id: true },
      });

    if (existingProposal) {
      throw new AppError(
        "This enforcement case already has an active termination proposal.",
        409,
      );
    }
    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      ALL_PLATFORM_ROLES,
    );

    const actor = await getActorSnapshot(tx, authority.employeeId);

    const proposal = await tx.organizationTerminationProposal.create({
      data: {
        enforcementCaseId: caseId,
        initiatedByEmployeeId: authority.employeeId,
        reason: data.reason,
      },
    });

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId,
        eventType: "TERMINATION_PROPOSAL_INITIATED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: actor.name,
        actorEmployeeNumberSnapshot: actor.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          proposalId: proposal.id,
          reason: data.reason,
          initiatedAt: proposal.initiatedAt.toISOString(),
          enforcementCaseApprovedByEmployeeId:
            enforcementCase.approvedByEmployeeId,
          enforcementCaseApprovedAt:
            enforcementCase.approvedAt.toISOString(),
        },
      },
    });

    return proposal;
  });
};

export const reviewOrganizationTerminationProposal = async (
  proposalId: string,
  actorUserId: string,
  data: ReviewOrganizationTerminationProposalInput,
) => {
  return prisma.$transaction(async (tx) => {
    const initialProposal =
      await tx.organizationTerminationProposal.findUnique({
        where: { id: proposalId },
        select: {
          enforcementCase: {
            select: { organizationId: true },
          },
        },
      });

    if (!initialProposal) {
      throw new AppError("Termination proposal not found.", 404);
    }

    const organizationId =
      initialProposal.enforcementCase.organizationId;

    await lockOrganization(tx, organizationId);

    const lockedProposals = await tx.$queryRaw<
      {
        id: string;
        enforcementCaseId: string;
        initiatedByEmployeeId: string;
        status: string;
      }[]
    >`
      SELECT
        "id",
        "enforcementCaseId",
        "initiatedByEmployeeId",
        "status"
      FROM "OrganizationTerminationProposal"
      WHERE "id" = ${proposalId}
      FOR UPDATE
    `;

    const proposal = lockedProposals[0];

    if (!proposal) {
      throw new AppError("Termination proposal not found.", 404);
    }

    if (proposal.status !== "PENDING_APPROVAL") {
      throw new AppError(
        "Only pending termination proposals can be reviewed.",
        409,
      );
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (!organization || organization.terminatedAt) {
      throw new AppError(
        "The organization is unavailable for termination review.",
        409,
      );
    }

    if (!organization.suspendedAt) {
      throw new AppError(
        "The organization must remain suspended during termination review.",
        409,
      );
    }


    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      ALL_PLATFORM_ROLES,
    );

    if (authority.employeeId === proposal.initiatedByEmployeeId) {
      throw new AppError(
        "The termination proposal initiator cannot review their own proposal.",
        403,
      );
    }

    const actor = await getActorSnapshot(tx, authority.employeeId);
    const now = new Date();

    const enforcementCase =
      await tx.organizationEnforcementCase.findUnique({
        where: { id: proposal.enforcementCaseId },
        select: {
          status: true,
          approvedByEmployeeId: true,
          approvedAt: true,
        },
      });

    if (
      !enforcementCase ||
      enforcementCase.status !== "ACTIVE" ||
      !enforcementCase.approvedByEmployeeId ||
      !enforcementCase.approvedAt
    ) {
      throw new AppError(
        "The underlying enforcement case is no longer eligible for termination review.",
        409,
      );
    }

    const approved = data.decision === "APPROVE";
    const responseDeadline = approved
      ? new Date(
          now.getTime() + RESPONSE_PERIOD_DAYS * 24 * 60 * 60 * 1000,
        )
      : null;

    const updatedProposal =
      await tx.organizationTerminationProposal.update({
        where: { id: proposalId },
        data: approved
          ? {
              status: "RESPONSE_PERIOD",
              approvedByEmployeeId: authority.employeeId,
              approvedAt: now,
              responseDeadline,
            }
          : {
              status: "REJECTED",
            },
      });

    if (approved) {
      await tx.organizationEnforcementCase.update({
        where: { id: proposal.enforcementCaseId },
        data: {
          status: "TERMINATION_REVIEW",
          nextReviewAt: responseDeadline,
        },
      });
    }

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId: proposal.enforcementCaseId,
        eventType: approved
          ? "TERMINATION_PROPOSAL_APPROVED"
          : "TERMINATION_PROPOSAL_REJECTED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: actor.name,
        actorEmployeeNumberSnapshot: actor.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          proposalId,
          decision: data.decision,
          initiatedByEmployeeId: proposal.initiatedByEmployeeId,
          reviewedAt: now.toISOString(),
          responseDeadline: responseDeadline?.toISOString() ?? null,
          rejectionReason:
            data.decision === "REJECT" ? data.reason : null,
        },
        createdAt: now,
      },
    });

    return updatedProposal;
  });
};

const hashConfirmationPhrase = (
  proposalId: string,
  employeeId: string,
  phrase: string,
) =>
  createHash("sha256")
    .update(`${proposalId}:${employeeId}:${phrase}`)
    .digest("hex");

export const issueOrganizationTerminationConfirmation = async (
  proposalId: string,
  actorUserId: string,
) => {
  return prisma.$transaction(async (tx) => {
    const initialProposal =
      await tx.organizationTerminationProposal.findUnique({
        where: { id: proposalId },
        select: {
          enforcementCase: {
            select: { organizationId: true },
          },
        },
      });

    if (!initialProposal) {
      throw new AppError("Termination proposal not found.", 404);
    }

    const organizationId =
      initialProposal.enforcementCase.organizationId;

    await lockOrganization(tx, organizationId);

    const lockedProposals = await tx.$queryRaw<
      {
        id: string;
        enforcementCaseId: string;
        initiatedByEmployeeId: string;
        approvedByEmployeeId: string | null;
        status: string;
        responseDeadline: Date | null;
        confirmationUsedAt: Date | null;
      }[]
    >`
      SELECT
        "id",
        "enforcementCaseId",
        "initiatedByEmployeeId",
        "approvedByEmployeeId",
        "status",
        "responseDeadline",
        "confirmationUsedAt"
      FROM "OrganizationTerminationProposal"
      WHERE "id" = ${proposalId}
      FOR UPDATE
    `;

    const proposal = lockedProposals[0];

    if (!proposal) {
      throw new AppError("Termination proposal not found.", 404);
    }

    if (
      proposal.status !== "RESPONSE_PERIOD" ||
      !proposal.responseDeadline
    ) {
      throw new AppError(
        "The proposal is not eligible for final termination confirmation.",
        409,
      );
    }

    const now = new Date();

    if (now < proposal.responseDeadline) {
      throw new AppError(
        "The organization's 14-day response period has not elapsed.",
        409,
      );
    }

    if (proposal.confirmationUsedAt) {
      throw new AppError(
        "The termination confirmation has already been used.",
        409,
      );
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (
      !organization ||
      !organization.suspendedAt ||
      organization.terminatedAt
    ) {
      throw new AppError(
        "The organization is not eligible for termination.",
        409,
      );
    }

    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      [PLATFORM_ROLES.COMPLIANCE_OFFICER],
    );

    if (
      authority.employeeId === proposal.initiatedByEmployeeId ||
      authority.employeeId === proposal.approvedByEmployeeId
    ) {
      throw new AppError(
        "The initiator and proposal approver cannot execute final termination.",
        403,
      );
    }

    const enforcementCase =
      await tx.organizationEnforcementCase.findUnique({
        where: { id: proposal.enforcementCaseId },
        select: { status: true },
      });

    if (!enforcementCase || enforcementCase.status !== "TERMINATION_REVIEW") {
      throw new AppError(
        "The enforcement case is not in termination review.",
        409,
      );
    }

    const phrase = randomBytes(24).toString("base64url");
    const expiresAt = new Date(
      now.getTime() + CONFIRMATION_EXPIRY_MINUTES * 60 * 1000,
    );

    await tx.organizationTerminationProposal.update({
      where: { id: proposalId },
      data: {
        confirmationPhraseHash: hashConfirmationPhrase(
          proposalId,
          authority.employeeId,
          phrase,
        ),
        confirmationExpiresAt: expiresAt,
        confirmationIssuedToEmployeeId: authority.employeeId,
        confirmationUsedAt: null,
      },
    });

    const actor = await getActorSnapshot(tx, authority.employeeId);

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId: proposal.enforcementCaseId,
        eventType: "TERMINATION_CONFIRMATION_ISSUED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: actor.name,
        actorEmployeeNumberSnapshot: actor.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          proposalId,
          issuedAt: now.toISOString(),
          expiresAt: expiresAt.toISOString(),
          issuedToEmployeeId: authority.employeeId,
        },
        createdAt: now,
      },
    });

    return {
      proposalId,
      confirmationPhrase: phrase,
      expiresAt,
    };
  });
};

export const executeOrganizationTermination = async (
  proposalId: string,
  actorUserId: string,
  data: ExecuteOrganizationTerminationInput,
) => {
  return prisma.$transaction(async (tx) => {
    const initialProposal =
      await tx.organizationTerminationProposal.findUnique({
        where: { id: proposalId },
        select: {
          enforcementCase: {
            select: { organizationId: true },
          },
        },
      });

    if (!initialProposal) {
      throw new AppError("Termination proposal not found.", 404);
    }

    const organizationId =
      initialProposal.enforcementCase.organizationId;

    await lockOrganization(tx, organizationId);

    const lockedProposals = await tx.$queryRaw<
      {
        id: string;
        enforcementCaseId: string;
        initiatedByEmployeeId: string;
        approvedByEmployeeId: string | null;
        status: string;
        responseDeadline: Date | null;
        confirmationPhraseHash: string | null;
        confirmationExpiresAt: Date | null;
        confirmationIssuedToEmployeeId: string | null;
        confirmationUsedAt: Date | null;
      }[]
    >`
      SELECT
        "id",
        "enforcementCaseId",
        "initiatedByEmployeeId",
        "approvedByEmployeeId",
        "status",
        "responseDeadline",
        "confirmationPhraseHash",
        "confirmationExpiresAt",
        "confirmationIssuedToEmployeeId",
        "confirmationUsedAt"
      FROM "OrganizationTerminationProposal"
      WHERE "id" = ${proposalId}
      FOR UPDATE
    `;

    const proposal = lockedProposals[0];

    if (!proposal) {
      throw new AppError("Termination proposal not found.", 404);
    }

    if (
      proposal.status !== "RESPONSE_PERIOD" ||
      !proposal.responseDeadline
    ) {
      throw new AppError(
        "The termination proposal is not ready for execution.",
        409,
      );
    }

    const now = new Date();

    if (now < proposal.responseDeadline) {
      throw new AppError(
        "The organization's 14-day response period has not elapsed.",
        409,
      );
    }

    const authority = await requirePlatformAuthority(
      tx,
      actorUserId,
      [PLATFORM_ROLES.COMPLIANCE_OFFICER],
    );

    if (
      authority.employeeId === proposal.initiatedByEmployeeId ||
      authority.employeeId === proposal.approvedByEmployeeId
    ) {
      throw new AppError(
        "The initiator and proposal approver cannot execute final termination.",
        403,
      );
    }

    if (
      !proposal.confirmationPhraseHash ||
      !proposal.confirmationExpiresAt ||
      !proposal.confirmationIssuedToEmployeeId ||
      proposal.confirmationUsedAt
    ) {
      throw new AppError(
        "A valid unused termination confirmation is required.",
        409,
      );
    }

    if (proposal.confirmationIssuedToEmployeeId !== authority.employeeId) {
      throw new AppError(
        "Only the Compliance Officer who received the confirmation phrase can execute termination.",
        403,
      );
    }

    if (now >= proposal.confirmationExpiresAt) {
      throw new AppError(
        "The termination confirmation phrase has expired. Request a new one.",
        409,
      );
    }

    const suppliedHash = Buffer.from(
      hashConfirmationPhrase(
        proposalId,
        authority.employeeId,
        data.confirmationPhrase,
      ),
      "hex",
    );
    const storedHash = Buffer.from(
      proposal.confirmationPhraseHash,
      "hex",
    );

    if (
      suppliedHash.length !== storedHash.length ||
      !timingSafeEqual(suppliedHash, storedHash)
    ) {
      throw new AppError("The termination confirmation phrase is incorrect.", 403);
    }

    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: {
        id: true,
        suspendedAt: true,
        terminatedAt: true,
      },
    });

    if (
      !organization ||
      !organization.suspendedAt ||
      organization.terminatedAt
    ) {
      throw new AppError(
        "The organization is not eligible for termination.",
        409,
      );
    }

    const platformConfiguration = await tx.platformConfiguration.findUnique({
      where: { id: "platform" },
      select: { operatorOrganizationId: true },
    });

    if (platformConfiguration?.operatorOrganizationId === organizationId) {
      throw new AppError(
        "AGTE Official is protected from organization termination.",
        403,
      );
    }

    const lockedCases = await tx.$queryRaw<
      { id: string; status: string }[]
    >`
      SELECT "id", "status"
      FROM "OrganizationEnforcementCase"
      WHERE "id" = ${proposal.enforcementCaseId}
      FOR UPDATE
    `;

    const enforcementCase = lockedCases[0];

    if (
      !enforcementCase ||
      enforcementCase.status !== "TERMINATION_REVIEW"
    ) {
      throw new AppError(
        "The enforcement case is not in termination review.",
        409,
      );
    }

    const actor = await getActorSnapshot(tx, authority.employeeId);

    await tx.organization.update({
      where: { id: organizationId },
      data: { terminatedAt: now },
    });

    await tx.organizationTerminationProposal.update({
      where: { id: proposalId },
      data: {
        status: "TERMINATED",
        executedByEmployeeId: authority.employeeId,
        executedAt: now,
        confirmationUsedAt: now,
      },
    });

    await tx.organizationEnforcementCase.update({
      where: { id: proposal.enforcementCaseId },
      data: {
        status: "TERMINATED",
        nextReviewAt: null,
      },
    });

    await tx.organizationEnforcementEvent.create({
      data: {
        caseId: proposal.enforcementCaseId,
        eventType: "ORGANIZATION_TERMINATED",
        actorEmployeeId: authority.employeeId,
        actorNameSnapshot: actor.name,
        actorEmployeeNumberSnapshot: actor.employeeNumber,
        authorityRoleSnapshot: authority.roles.join(","),
        details: {
          proposalId,
          organizationId,
          terminatedAt: now.toISOString(),
          initiatedByEmployeeId: proposal.initiatedByEmployeeId,
          approvedByEmployeeId: proposal.approvedByEmployeeId,
          executedByEmployeeId: authority.employeeId,
        },
        createdAt: now,
      },
    });

    return {
      organizationId,
      proposalId,
      status: "TERMINATED" as const,
      terminatedAt: now,
    };
  });
};
