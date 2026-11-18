import { z } from "zod";
import { generationIdSchema, vaultIdSchema } from "../core/crypto/protocol";

export const deleteAccountSchema = z.strictObject({
  accountPassword: z.string().min(1).max(128),
  expectedVault: z
    .strictObject({
      vaultId: vaultIdSchema,
      generationId: generationIdSchema,
      keyRevision: z.number().int().positive(),
    })
    .nullable(),
});
export const accountDeletedSchema = z.strictObject({
  status: z.literal("deleted"),
});
