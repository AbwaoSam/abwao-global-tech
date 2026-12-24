import { z } from "zod";

export const changeMembershipRoleSchema = z.object({
  role: z.enum(["ADMIN", "MEMBER"]),
});

export type ChangeMembershipRoleInput = z.infer<
  typeof changeMembershipRoleSchema
>;
