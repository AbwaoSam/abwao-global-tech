import { z } from "zod";

const paginationSchema = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const listPlatformOrganizationsSchema = z.object({
  ...paginationSchema,
  search: z.string().trim().min(1).optional(),
  archived: z.enum(["true", "false"]).optional(),
  suspended: z.enum(["true", "false"]).optional(),
  terminated: z.enum(["true", "false"]).optional(),
});

export const platformOrganizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

export const listPlatformOrganizationMembershipsSchema = z.object({
  ...paginationSchema,
});

export const listPlatformOrganizationEnforcementCasesSchema = z.object({
  ...paginationSchema,
  caseType: z
    .enum([
      "DISCIPLINARY_ABUSE",
      "DISCIPLINARY_COMPLIANCE",
      "EMERGENCY_SECURITY",
    ])
    .optional(),
});

export type ListPlatformOrganizationsInput = z.infer<
  typeof listPlatformOrganizationsSchema
>;

export type ListPlatformOrganizationMembershipsInput = z.infer<
  typeof listPlatformOrganizationMembershipsSchema
>;

export type ListPlatformOrganizationEnforcementCasesInput = z.infer<
  typeof listPlatformOrganizationEnforcementCasesSchema
>;
