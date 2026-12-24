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

router.post(
  "/organizations/:organizationId/archive",
  archiveOrganizationController,
);

router.post(
  "/organizations/:organizationId/restore",
  restoreOrganizationController,
);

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

export default router;
