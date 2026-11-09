import { z } from "zod";
import { decodeBase64Url } from "../core/crypto/encoding";
import {
  type AccountId,
  encryptedObjectSchema,
  generationIdSchema,
  type KeyEnvelope,
  keyEnvelopeSchema,
  vaultIdSchema,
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

export const vaultSnapshotSchema = z
  .object({
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    vaultRevision: revisionSchema,
    keyRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    objects: z.array(encryptedObjectSchema),
  })
  .strict();
export type VaultSnapshot = z.infer<typeof vaultSnapshotSchema>;

function canonicalWrappedKey(envelope: KeyEnvelope) {
  try {
    return (
      decodeBase64Url(envelope.ciphertext).length === 48 &&
      decodeBase64Url(envelope.nonce).length === 12 &&
      decodeBase64Url(envelope.salt).length === 16
    );
  } catch {
    return false;
  }
}
const masterEnvelopeSchema = keyEnvelopeSchema
  .extend({ purpose: z.literal("master"), ciphertext: z.string().length(64) })
  .refine(canonicalWrappedKey, "Invalid wrapped vault key encoding.");
const recoveryEnvelopeSchema = keyEnvelopeSchema
  .extend({ purpose: z.literal("recovery"), ciphertext: z.string().length(64) })
  .refine(canonicalWrappedKey, "Invalid wrapped vault key encoding.");

export const createVaultSchema = z
  .object({
    requestId: z.string().uuid(),
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    masterEnvelope: masterEnvelopeSchema,
    recoveryEnvelope: recoveryEnvelopeSchema,
  })
  .strict()
  .superRefine((command, context) => {
    for (const field of ["masterEnvelope", "recoveryEnvelope"] as const) {
      const envelope = command[field];
      if (envelope.vaultId !== command.vaultId || envelope.keyRevision !== 1)
        context.addIssue({
          code: "custom",
          path: [field],
          message: "Initial envelope identity does not match the vault.",
        });
    }
  });
export type CreateVault = z.infer<typeof createVaultSchema>;

export const vaultCreatedSchema = z
  .object({
    kind: z.literal("vault-created"),
    requestId: z.string().uuid(),
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    vaultRevision: z.literal(0),
    keyRevision: z.literal(1),
  })
  .strict();
export type VaultCreated = z.infer<typeof vaultCreatedSchema>;

export const accountVaultSchema = vaultSnapshotSchema
  .extend({
    masterEnvelope: masterEnvelopeSchema,
    recoveryEnvelope: recoveryEnvelopeSchema,
  })
  .superRefine((vault, context) => {
    for (const field of ["masterEnvelope", "recoveryEnvelope"] as const) {
      const envelope = vault[field];
      if (
        envelope.vaultId !== vault.vaultId ||
        envelope.keyRevision !== vault.keyRevision
      )
        context.addIssue({
          code: "custom",
          path: [field],
          message: "Stored envelope identity does not match the vault.",
        });
    }
  });
export type AccountVault = z.infer<typeof accountVaultSchema>;

export const committedRequestSchema = z.union([
  vaultCreatedSchema,
  mutationResultSchema,
]);
export type CommittedRequest = z.infer<typeof committedRequestSchema>;
