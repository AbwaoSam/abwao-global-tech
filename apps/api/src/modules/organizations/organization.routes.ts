import { Router } from "express";
import { authenticate } from "../../common/middleware/auth.middleware";
import {
  createOrganizationController,
  changeOrganizationMemberRoleController,
  removeOrganizationMemberController,
  leaveOrganizationController,
  transferOrganizationOwnershipController,
  createOrganizationInvitationController,
  acceptOrganizationInvitationController,
  revokeOrganizationInvitationController,
  archiveOrganizationController,
  restoreOrganizationController,
  createOrganizationEnforcementCaseController,
  approveOrganizationEnforcementCaseController,
  reviewEmergencyOrganizationEnforcementCaseController,
  reassignOrganizationEnforcementCaseController,
  resolveOrganizationEnforcementCaseController,
  initiateOrganizationTerminationProposalController,
  reviewOrganizationTerminationProposalController,
  issueOrganizationTerminationConfirmationController,
  executeOrganizationTerminationController,
  generateOrganizationDeletionPhraseController,
  confirmOrganizationDeletionController,
  cancelOrganizationDeletionController,
  placeOrganizationLegalHoldController,
  listOrganizationLegalHoldsController,
  getOrganizationLegalHoldController,
  releaseOrganizationLegalHoldController,
} from "./organization.controller";

const router = Router();

router.use(authenticate);

// Organization creation
router.post("/organizations", createOrganizationController);

// Membership management
router.patch(
  "/organizations/:organizationId/members/:userId/role",
  changeOrganizationMemberRoleController,
);

router.delete(
  "/organizations/:organizationId/members/:userId",
  removeOrganizationMemberController,
);

router.post(
  "/organizations/:organizationId/leave",
  leaveOrganizationController,
);

router.post(
  "/organizations/:organizationId/transfer-ownership",
  transferOrganizationOwnershipController,
);

// Organization invitations
router.post(
  "/organizations/:organizationId/invitations",
  createOrganizationInvitationController,
);

router.post("/invitations/accept", acceptOrganizationInvitationController);

router.post(
  "/organizations/:organizationId/invitations/:invitationId/revoke",
  revokeOrganizationInvitationController,
);

// Archive and restore
router.post(
  "/organizations/:organizationId/archive",
  archiveOrganizationController,
);

router.post(
  "/organizations/:organizationId/restore",
  restoreOrganizationController,
);

// Organization enforcement
router.post(
  "/organizations/:organizationId/enforcement-cases",
  createOrganizationEnforcementCaseController,
);

router.post(
  "/organizations/enforcement-cases/:caseId/approve",
  approveOrganizationEnforcementCaseController,
);

router.post(
  "/organizations/enforcement-cases/:caseId/emergency-review",
  reviewEmergencyOrganizationEnforcementCaseController,
);

router.post(
  "/organizations/enforcement-cases/:caseId/reassign",
  reassignOrganizationEnforcementCaseController,
);

router.post(
  "/organizations/enforcement-cases/:caseId/resolve",
  resolveOrganizationEnforcementCaseController,
);

// Organization termination governance
router.post(
  "/organizations/enforcement-cases/:caseId/termination-proposals",
  initiateOrganizationTerminationProposalController,
);

router.post(
  "/organizations/termination-proposals/:proposalId/review",
  reviewOrganizationTerminationProposalController,
);

router.post(
  "/organizations/termination-proposals/:proposalId/confirmation",
  issueOrganizationTerminationConfirmationController,
);

router.post(
  "/organizations/termination-proposals/:proposalId/execute",
  executeOrganizationTerminationController,
);

// Organization deletion governance
router.post(
  "/organizations/:organizationId/deletion/confirmation-phrase",
  generateOrganizationDeletionPhraseController,
);

router.post(
  "/organizations/:organizationId/deletion/confirm",
  confirmOrganizationDeletionController,
);

router.post(
  "/organizations/:organizationId/deletion/cancel",
  cancelOrganizationDeletionController,
);

// Organization legal-hold governance
router.post(
  "/organizations/:organizationId/legal-holds",
  placeOrganizationLegalHoldController,
);

router.get("/organizations/legal-holds", listOrganizationLegalHoldsController);

router.get(
  "/organizations/legal-holds/:legalHoldId",
  getOrganizationLegalHoldController,
);

router.post(
  "/organizations/legal-holds/:legalHoldId/release",
  releaseOrganizationLegalHoldController,
);

export default router;
