import { z } from "zod";

export const generateOrganizationDeletionPhraseSchema = z.object({
  password: z
    .string()
    .min(8)
    .refine((value) => new TextEncoder().encode(value).length <= 72, {
      message: "Password must not exceed 72 bytes",
    }),
});

export const confirmOrganizationDeletionSchema = z.object({
  confirmationPhrase: z.string().min(1).max(32),
});

export type GenerateOrganizationDeletionPhraseInput = z.infer<
  typeof generateOrganizationDeletionPhraseSchema
>;

export type ConfirmOrganizationDeletionInput = z.infer<
  typeof confirmOrganizationDeletionSchema
>;
