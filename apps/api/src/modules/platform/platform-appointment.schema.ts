import { z } from "zod";

export const createPlatformAppointmentSchema = z.object({
  targetEmployeeId: z.string().uuid(),
  roleCode: z.enum([
    "SUPER_ADMIN",
    "TRUST_SAFETY_OFFICER",
    "COMPLIANCE_OFFICER",
    "PLATFORM_SECURITY_OFFICER",
  ]),
  reason: z.string().trim().min(1).max(1000),
});

export const revokePlatformAppointmentSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
});

export type CreatePlatformAppointmentInput = z.infer<
  typeof createPlatformAppointmentSchema
>;

export type RevokePlatformAppointmentInput = z.infer<
  typeof revokePlatformAppointmentSchema
>;
