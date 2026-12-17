import { z } from "zod";

export const changePlatformEmployeeStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "TERMINATED"]),
  reason: z.string().trim().min(1).max(1000),
});

export const listPlatformEmployeesSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["ACTIVE", "SUSPENDED", "TERMINATED"]).optional(),
  department: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

export const platformEmployeeParamsSchema = z.object({
  employeeId: z.string().uuid(),
});

export const listEmployeeAppointmentsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["ACTIVE", "REVOKED"]).optional(),
});

export const createPlatformEmployeeSchema = z.object({
  userId: z.string().uuid(),
  department: z.string().trim().min(1).max(100),
  jobTitle: z.string().trim().min(1).max(150),
  reason: z.string().trim().min(1).max(1000),
});
