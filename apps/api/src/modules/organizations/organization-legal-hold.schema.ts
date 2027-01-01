import { z } from "zod";

const paginationSchema = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

export const createOrganizationLegalHoldSchema = z.object({
  matterReference: z.string().trim().min(1).max(500),
  reason: z.string().trim().min(10).max(5000),
});

export const releaseOrganizationLegalHoldSchema = z.object({
  reason: z.string().trim().min(10).max(5000),
});

export const listOrganizationLegalHoldsSchema = z.object({
  ...paginationSchema,
  status: z.enum(["ACTIVE", "RELEASED"]).optional(),
  organizationId: z.string().uuid().optional(),
});

export const organizationLegalHoldParamsSchema = z.object({
  legalHoldId: z.string().uuid(),
});

export const organizationLegalHoldOrganizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

export type CreateOrganizationLegalHoldInput = z.infer<
  typeof createOrganizationLegalHoldSchema
>;

export type ReleaseOrganizationLegalHoldInput = z.infer<
  typeof releaseOrganizationLegalHoldSchema
>;

export type ListOrganizationLegalHoldsInput = z.infer<
  typeof listOrganizationLegalHoldsSchema
>;
