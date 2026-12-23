import { z } from "zod";

export const createOrganizationEnforcementCaseSchema = z.object({
  caseType: z.enum([
    "DISCIPLINARY_ABUSE",
    "DISCIPLINARY_COMPLIANCE",
    "EMERGENCY_SECURITY",
  ]),
  reason: z.string().trim().min(10).max(5000),
  evidenceRefs: z.array(z.string().trim().min(1).max(1000)).max(100).optional(),
});

export type CreateOrganizationEnforcementCaseInput = z.infer<
  typeof createOrganizationEnforcementCaseSchema
>;

export const reviewEmergencyOrganizationEnforcementCaseSchema = z.object({
  outcome: z.enum(["CONFIRMED", "LIFTED", "DISMISSED"]),
});

export type ReviewEmergencyOrganizationEnforcementCaseInput = z.infer<
  typeof reviewEmergencyOrganizationEnforcementCaseSchema
>;

export const reassignOrganizationEnforcementCaseSchema = z.object({
  employeeId: z.string().uuid(),
  reason: z.string().trim().min(10).max(5000),
});

export type ReassignOrganizationEnforcementCaseInput = z.infer<
  typeof reassignOrganizationEnforcementCaseSchema
>;

export const resolveOrganizationEnforcementCaseSchema = z.object({
  outcome: z.enum(["LIFTED", "DISMISSED"]),
  reason: z.string().trim().min(10).max(5000),
});

export type ResolveOrganizationEnforcementCaseInput = z.infer<
  typeof resolveOrganizationEnforcementCaseSchema
>;
