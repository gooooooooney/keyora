import { z } from "zod";
import {
  type AccountId,
  encryptedObjectSchema,
  generationIdSchema,
} from "../core/crypto/protocol";

const revisionSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

export const objectMutationSchema = z
  .object({
    requestId: z.string().uuid(),
    expectedVaultRevision: revisionSchema,
    expectedKeyRevision: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER),
    expectedObjectRevision: revisionSchema.nullable(),
    object: encryptedObjectSchema,
  })
  .strict()
  .superRefine((command, context) => {
    if (command.object.revision !== (command.expectedObjectRevision ?? 0) + 1)
      context.addIssue({
        code: "custom",
        path: ["object", "revision"],
        message: "Object revision must advance by one.",
      });
  });

export type ObjectMutation = z.infer<typeof objectMutationSchema>;

export const mutationResultSchema = z
  .object({
    requestId: z.string().uuid(),
    generationId: generationIdSchema,
    vaultRevision: revisionSchema,
    objectRevision: revisionSchema,
  })
  .strict();

export type MutationResult = z.infer<typeof mutationResultSchema>;

export interface VaultRepository {
  commitObjectMutation(
    accountId: AccountId,
    command: ObjectMutation,
  ): Promise<MutationResult>;
}
