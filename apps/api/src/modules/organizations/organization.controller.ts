import type { Request, Response, NextFunction } from "express";
import {
  createOrganization,
  archiveOrganization,
  restoreOrganization,
} from "./organization.service";
import {
  changeOrganizationMemberRole,
  removeOrganizationMember,
  leaveOrganization,
  transferOrganizationOwnership,
} from "./organization-membership.service";
import {
  createOrganizationInvitation,
  acceptOrganizationInvitation,
  revokeOrganizationInvitation,
} from "./organization-invitation.service";

import {
  placeOrganizationLegalHold,
  listOrganizationLegalHolds,
  getOrganizationLegalHold,
  releaseOrganizationLegalHold,
} from "./organization-legal-hold.service";

import {
  createOrganizationLegalHoldSchema,
  releaseOrganizationLegalHoldSchema,
  listOrganizationLegalHoldsSchema,
  organizationLegalHoldParamsSchema,
  organizationLegalHoldOrganizationParamsSchema,
} from "./organization-legal-hold.schema";

import { createOrganizationSchema } from "./organization.schema";
import { changeMembershipRoleSchema } from "./organization-membership.schema";
import { createOrganizationInvitationSchema } from "./organization-invitation.schema";
import {
  createOrganizationEnforcementCase,
  approveOrganizationEnforcementCase,
  reviewEmergencyOrganizationEnforcementCase,
  reassignOrganizationEnforcementCase,
  resolveOrganizationEnforcementCase,
} from "./organization-enforcement.service";

import {
  initiateOrganizationTerminationProposal,
  reviewOrganizationTerminationProposal,
  issueOrganizationTerminationConfirmation,
  executeOrganizationTermination,
} from "./organization-termination.service";

import {
  createOrganizationEnforcementCaseSchema,
  reviewEmergencyOrganizationEnforcementCaseSchema,
  reassignOrganizationEnforcementCaseSchema,
  resolveOrganizationEnforcementCaseSchema,
  initiateOrganizationTerminationProposalSchema,
  reviewOrganizationTerminationProposalSchema,
  executeOrganizationTerminationSchema,
} from "./organization-enforcement.schema";

import { organizationEnforcementCaseParamsSchema } from "./organization-http.schema";

import {
  organizationParamsSchema,
  organizationMemberParamsSchema,
  organizationInvitationParamsSchema,
  acceptOrganizationInvitationSchema,
  transferOrganizationOwnershipSchema,
  organizationTerminationProposalParamsSchema,
} from "./organization-http.schema";

import {
  generateOrganizationDeletionPhrase,
  confirmOrganizationDeletion,
  cancelOrganizationDeletion,
} from "./organization-deletion.service";

import {
  generateOrganizationDeletionPhraseSchema,
  confirmOrganizationDeletionSchema,
} from "./organization-deletion.schema";

export const createOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = createOrganizationSchema.parse(req.body);

    const result = await createOrganization(req.user!.id, data);

    return res.status(201).json({
      success: true,
      message: "Organization created successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const changeOrganizationMemberRoleController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId, userId } = organizationMemberParamsSchema.parse(
      req.params,
    );
    const data = changeMembershipRoleSchema.parse(req.body);

    const result = await changeOrganizationMemberRole(
      organizationId,
      req.user!.id,
      userId,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization member role updated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const removeOrganizationMemberController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId, userId } = organizationMemberParamsSchema.parse(
      req.params,
    );

    const result = await removeOrganizationMember(
      organizationId,
      req.user!.id,
      userId,
    );

    return res.status(200).json({
      success: true,
      message: "Organization member removed successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const leaveOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await leaveOrganization(organizationId, req.user!.id);

    return res.status(200).json({
      success: true,
      message: "You have left the organization successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const transferOrganizationOwnershipController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const { targetUserId } = transferOrganizationOwnershipSchema.parse(
      req.body,
    );

    const result = await transferOrganizationOwnership(
      organizationId,
      req.user!.id,
      targetUserId,
    );

    return res.status(200).json({
      success: true,
      message: "Organization ownership transferred successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const createOrganizationInvitationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const data = createOrganizationInvitationSchema.parse(req.body);

    const result = await createOrganizationInvitation(
      organizationId,
      req.user!.id,
      data,
    );

    return res.status(201).json({
      success: true,
      message: "Organization invitation created successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const acceptOrganizationInvitationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { token } = acceptOrganizationInvitationSchema.parse(req.body);

    const result = await acceptOrganizationInvitation(req.user!.id, token);

    return res.status(200).json({
      success: true,
      message: "Organization invitation accepted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const revokeOrganizationInvitationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId, invitationId } =
      organizationInvitationParamsSchema.parse(req.params);

    const result = await revokeOrganizationInvitation(
      organizationId,
      invitationId,
      req.user!.id,
    );

    return res.status(200).json({
      success: true,
      message: "Organization invitation revoked successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const archiveOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await archiveOrganization(organizationId, req.user!.id);

    return res.status(200).json({
      success: true,
      message: "Organization archived successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const restoreOrganizationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await restoreOrganization(organizationId, req.user!.id);

    return res.status(200).json({
      success: true,
      message: "Organization restored successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const createOrganizationEnforcementCaseController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const data = createOrganizationEnforcementCaseSchema.parse(req.body);

    const result = await createOrganizationEnforcementCase(
      organizationId,
      req.user!.id,
      data,
    );

    return res.status(201).json({
      success: true,
      message: "Organization enforcement case created successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const approveOrganizationEnforcementCaseController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { caseId } = organizationEnforcementCaseParamsSchema.parse(
      req.params,
    );

    const result = await approveOrganizationEnforcementCase(
      caseId,
      req.user!.id,
    );

    return res.status(200).json({
      success: true,
      message: "Organization enforcement case approved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const reviewEmergencyOrganizationEnforcementCaseController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { caseId } = organizationEnforcementCaseParamsSchema.parse(
      req.params,
    );

    const { outcome } = reviewEmergencyOrganizationEnforcementCaseSchema.parse(
      req.body,
    );

    const result = await reviewEmergencyOrganizationEnforcementCase(
      caseId,
      req.user!.id,
      outcome,
    );

    return res.status(200).json({
      success: true,
      message: "Emergency enforcement case reviewed successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const reassignOrganizationEnforcementCaseController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { caseId } = organizationEnforcementCaseParamsSchema.parse(
      req.params,
    );
    const data = reassignOrganizationEnforcementCaseSchema.parse(req.body);

    const result = await reassignOrganizationEnforcementCase(
      caseId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization enforcement case reassigned successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const resolveOrganizationEnforcementCaseController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { caseId } = organizationEnforcementCaseParamsSchema.parse(
      req.params,
    );
    const data = resolveOrganizationEnforcementCaseSchema.parse(req.body);

    const result = await resolveOrganizationEnforcementCase(
      caseId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization enforcement case resolved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const initiateOrganizationTerminationProposalController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { caseId } = organizationEnforcementCaseParamsSchema.parse(
      req.params,
    );
    const data = initiateOrganizationTerminationProposalSchema.parse(req.body);

    const result = await initiateOrganizationTerminationProposal(
      caseId,
      req.user!.id,
      data,
    );

    return res.status(201).json({
      success: true,
      message: "Organization termination proposal initiated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const reviewOrganizationTerminationProposalController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { proposalId } = organizationTerminationProposalParamsSchema.parse(
      req.params,
    );
    const data = reviewOrganizationTerminationProposalSchema.parse(req.body);

    const result = await reviewOrganizationTerminationProposal(
      proposalId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization termination proposal reviewed successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const issueOrganizationTerminationConfirmationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { proposalId } = organizationTerminationProposalParamsSchema.parse(
      req.params,
    );

    const result = await issueOrganizationTerminationConfirmation(
      proposalId,
      req.user!.id,
    );

    return res.status(200).json({
      success: true,
      message:
        "Termination confirmation phrase issued successfully. Store it securely; it will not be shown again.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const executeOrganizationTerminationController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { proposalId } = organizationTerminationProposalParamsSchema.parse(
      req.params,
    );
    const data = executeOrganizationTerminationSchema.parse(req.body);

    const result = await executeOrganizationTermination(
      proposalId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization terminated successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const generateOrganizationDeletionPhraseController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const data = generateOrganizationDeletionPhraseSchema.parse(req.body);

    const result = await generateOrganizationDeletionPhrase(
      organizationId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message:
        "Confirmation phrase generated. Save it securely; it will only be displayed once.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const confirmOrganizationDeletionController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);
    const data = confirmOrganizationDeletionSchema.parse(req.body);

    const result = await confirmOrganizationDeletion(
      organizationId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message:
        "Organization deletion confirmed. The 30-day grace period has started.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const cancelOrganizationDeletionController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } = organizationParamsSchema.parse(req.params);

    const result = await cancelOrganizationDeletion(
      organizationId,
      req.user!.id,
    );

    return res.status(200).json({
      success: true,
      message: "Organization deletion cancelled successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const placeOrganizationLegalHoldController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { organizationId } =
      organizationLegalHoldOrganizationParamsSchema.parse(req.params);

    const data = createOrganizationLegalHoldSchema.parse(req.body);

    const result = await placeOrganizationLegalHold(
      organizationId,
      req.user!.id,
      data,
    );

    return res.status(201).json({
      success: true,
      message: "Organization legal hold placed successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const listOrganizationLegalHoldsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const filters = listOrganizationLegalHoldsSchema.parse(req.query);

    const result = await listOrganizationLegalHolds(req.user!.id, filters);

    return res.status(200).json({
      success: true,
      message: "Organization legal holds retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getOrganizationLegalHoldController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { legalHoldId } = organizationLegalHoldParamsSchema.parse(req.params);

    const result = await getOrganizationLegalHold(req.user!.id, legalHoldId);

    return res.status(200).json({
      success: true,
      message: "Organization legal hold retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const releaseOrganizationLegalHoldController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { legalHoldId } = organizationLegalHoldParamsSchema.parse(req.params);

    const data = releaseOrganizationLegalHoldSchema.parse(req.body);

    const result = await releaseOrganizationLegalHold(
      legalHoldId,
      req.user!.id,
      data,
    );

    return res.status(200).json({
      success: true,
      message: "Organization legal hold released successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};
