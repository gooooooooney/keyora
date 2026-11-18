import { z } from "zod";
import { decodeBase64Url } from "../core/crypto/encoding";
import {
  type AccountId,
  encryptedObjectSchema,
  generationIdSchema,
  type KeyEnvelope,
  keyEnvelopeSchema,
  objectIdSchema,
  vaultIdSchema,
} from "../core/crypto/protocol";
import { RETENTION_MS } from "../core/domain/vault";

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

export const VAULT_LIMITS = {
  records: 5000,
  folders: 200,
  objectCiphertextBytes: 128 * 1024,
  activeCiphertextBytes: 8 * 1024 * 1024,
  batchBodyBytes: 16 * 1024 * 1024,
  jsonChunkBytes: 1_000_000,
} as const;

const deletedAtSchema = z
  .number()
  .int()
  .nonnegative()
  .max(8_640_000_000_000_000 - RETENTION_MS);
export const trashMetadataSchema = z
  .object({
    objectId: objectIdSchema,
    deletedAt: deletedAtSchema,
    purgeAt: z.number().int().nonnegative().max(8_640_000_000_000_000),
  })
  .strict()
  .refine(
    (metadata) => metadata.purgeAt === metadata.deletedAt + RETENTION_MS,
    "Invalid trash deadline.",
  );

export const objectBatchChangeSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("put"),
      expectedObjectRevision: revisionSchema.nullable(),
      object: encryptedObjectSchema,
      deletedAt: deletedAtSchema.nullable(),
    })
    .strict()
    .superRefine((change, context) => {
      if (change.object.revision !== (change.expectedObjectRevision ?? 0) + 1)
        context.addIssue({
          code: "custom",
          path: ["object", "revision"],
          message: "Object revision must advance by one.",
        });
      if (change.object.kind === "folder" && change.deletedAt !== null)
        context.addIssue({
          code: "custom",
          path: ["deletedAt"],
          message: "Folders cannot enter trash.",
        });
    }),
  z
    .object({
      kind: z.literal("delete"),
      objectId: objectIdSchema,
      objectKind: z.enum(["record", "folder"]),
      expectedObjectRevision: z
        .number()
        .int()
        .positive()
        .max(Number.MAX_SAFE_INTEGER),
    })
    .strict(),
]);
export type ObjectBatchChange = z.infer<typeof objectBatchChangeSchema>;

export const objectBatchSchema = z
  .object({
    requestId: z.string().uuid(),
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    expectedVaultRevision: revisionSchema.max(Number.MAX_SAFE_INTEGER - 1),
    expectedKeyRevision: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER),
    changes: z
      .array(objectBatchChangeSchema)
      .min(1)
      .max(VAULT_LIMITS.records + VAULT_LIMITS.folders),
  })
  .strict()
  .superRefine((command, context) => {
    const ids = new Set<string>();
    for (const [index, change] of command.changes.entries()) {
      const id =
        change.kind === "put" ? change.object.objectId : change.objectId;
      if (ids.has(id))
        context.addIssue({
          code: "custom",
          path: ["changes", index],
          message: "Duplicate mutation target.",
        });
      ids.add(id);
      if (
        change.kind === "put" &&
        (change.object.vaultId !== command.vaultId ||
          change.object.generationId !== command.generationId)
      )
        context.addIssue({
          code: "custom",
          path: ["changes", index, "object"],
          message: "Object identity does not match the batch.",
        });
    }
  });
export type ObjectBatch = z.infer<typeof objectBatchSchema>;

export const batchResultSchema = z
  .object({
    kind: z.literal("batch-committed"),
    requestId: z.string().uuid(),
    generationId: generationIdSchema,
    vaultRevision: revisionSchema,
    changedCount: z
      .number()
      .int()
      .min(1)
      .max(VAULT_LIMITS.records + VAULT_LIMITS.folders),
  })
  .strict();
export type BatchResult = z.infer<typeof batchResultSchema>;

export const accountVaultSchema = vaultSnapshotSchema
  .extend({
    masterEnvelope: masterEnvelopeSchema,
    recoveryEnvelope: recoveryEnvelopeSchema,
    trash: z.array(trashMetadataSchema).max(VAULT_LIMITS.records).default([]),
  })
  .superRefine((vault, context) => {
    for (const [index, object] of vault.objects.entries()) {
      if (
        object.vaultId !== vault.vaultId ||
        object.generationId !== vault.generationId
      )
        context.addIssue({
          code: "custom",
          path: ["objects", index],
          message: "Stored object identity does not match the snapshot.",
        });
    }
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
    const objects = new Map(
      vault.objects.map((object) => [object.objectId, object]),
    );
    const trashIds = new Set<string>();
    for (const [index, metadata] of vault.trash.entries()) {
      if (
        trashIds.has(metadata.objectId) ||
        objects.get(metadata.objectId)?.kind !== "record"
      )
        context.addIssue({
          code: "custom",
          path: ["trash", index],
          message: "Invalid trash object identity.",
        });
      trashIds.add(metadata.objectId);
    }
  });
export type AccountVault = z.infer<typeof accountVaultSchema>;

export const restoreResultSchema = z
  .object({
    requestId: z.string().uuid(),
    generationId: generationIdSchema,
    vaultRevision: revisionSchema,
    manifestDigest: z.string().regex(/^[a-f0-9]{64}$/),
    objectCount: z.number().int().nonnegative(),
  })
  .strict();
export const rotateVaultKeysSchema = z
  .strictObject({
    requestId: z.string().uuid(),
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    expectedKeyRevision: z
      .number()
      .int()
      .min(1)
      .max(Number.MAX_SAFE_INTEGER - 1),
    masterEnvelope: masterEnvelopeSchema,
    recoveryEnvelope: recoveryEnvelopeSchema,
  })
  .superRefine((command, context) => {
    for (const field of ["masterEnvelope", "recoveryEnvelope"] as const) {
      const envelope = command[field];
      if (
        envelope.vaultId !== command.vaultId ||
        envelope.keyRevision !== command.expectedKeyRevision + 1
      )
        context.addIssue({
          code: "custom",
          path: [field],
          message: "Envelope identity does not match the next key revision.",
        });
    }
  });
export type RotateVaultKeys = z.infer<typeof rotateVaultKeysSchema>;

export const vaultKeysRotatedSchema = z.strictObject({
  kind: z.literal("vault-keys-rotated"),
  requestId: z.string().uuid(),
  vaultId: vaultIdSchema,
  generationId: generationIdSchema,
  keyRevision: z.number().int().positive(),
});
export const committedRequestSchema = z.union([
  vaultKeysRotatedSchema,
  restoreResultSchema,
  vaultCreatedSchema,
  mutationResultSchema,
  batchResultSchema,
]);
export type CommittedRequest = z.infer<typeof committedRequestSchema>;
