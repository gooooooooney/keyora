import { z } from "zod";
import {
  encryptedObjectSchema,
  generationIdSchema,
  vaultIdSchema,
} from "../core/crypto/protocol";

export const p03SnapshotSchema = z
  .object({
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    vaultRevision: z.number().int().nonnegative(),
    keyRevision: z.number().int().positive(),
    objects: z.array(encryptedObjectSchema),
  })
  .strict();

export const p03RestoreSchema = z
  .object({
    generationId: generationIdSchema,
    expectedVaultRevision: z.number().int().nonnegative(),
    expectedKeyRevision: z.number().int().positive(),
  })
  .strict();

export const p03ChunkSchema = z
  .object({
    chunkId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
    expectedStagingRevision: z.number().int().nonnegative(),
    objects: z.array(encryptedObjectSchema).min(1).max(100),
  })
  .strict();

export const p03CommitSchema = z
  .object({
    requestId: z.string().uuid(),
    expectedVaultRevision: z.number().int().nonnegative(),
    expectedKeyRevision: z.number().int().positive(),
  })
  .strict();
