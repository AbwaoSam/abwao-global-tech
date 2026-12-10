import { z } from "zod";

export const createOrganizationInvitationSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  role: z.enum(["ADMIN", "MEMBER"]),
});

export type CreateOrganizationInvitationInput = z.infer<
  typeof createOrganizationInvitationSchema
>;
