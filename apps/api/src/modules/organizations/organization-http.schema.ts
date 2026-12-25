import { z } from "zod";

export const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

export const organizationMemberParamsSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
});

export const organizationInvitationParamsSchema = z.object({
  organizationId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

export const acceptOrganizationInvitationSchema = z.object({
  token: z.string().trim().min(1).max(256),
});

export const transferOrganizationOwnershipSchema = z.object({
  targetUserId: z.string().uuid(),
});

export const organizationEnforcementCaseParamsSchema = z.object({
  caseId: z.string().uuid(),
});

export const organizationTerminationProposalParamsSchema = z.object({
  proposalId: z.string().uuid(),
});
