import { z } from "zod";
import { generationIdSchema } from "../core/crypto/protocol";
import { p03ChunkSchema, p03CommitSchema, p03RestoreSchema } from "./p03";
import { trashMetadataSchema } from "./vault";

export const restoreChunkSchema = p03ChunkSchema.extend({
  trash: z.array(trashMetadataSchema).max(100),
});
export const restoreCommitSchema = p03CommitSchema.extend({
  manifestDigest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const restoreStartSchema = p03RestoreSchema.pick({ generationId: true });
export const restoreFrozenSchema = z
  .object({
    generationId: generationIdSchema,
    manifestDigest: restoreCommitSchema.shape.manifestDigest,
    objectCount: z.number().int().nonnegative(),
  })
  .strict();
export const restoreChunkResultSchema = z
  .object({
    generationId: generationIdSchema,
    chunkId: z.string(),
    stagingRevision: z.number().int().positive(),
    objectCount: z.number().int().positive(),
  })
  .strict();
