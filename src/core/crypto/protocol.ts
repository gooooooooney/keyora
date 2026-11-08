import { z } from "zod";

const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;

export const vaultIdSchema = z.string().uuid().brand<"VaultId">();
export const generationIdSchema = z.string().uuid().brand<"GenerationId">();
export const objectIdSchema = z.string().regex(idPattern).brand<"ObjectId">();
export const accountIdSchema = z.string().uuid().brand<"AccountId">();

export type VaultId = z.infer<typeof vaultIdSchema>;
export type GenerationId = z.infer<typeof generationIdSchema>;
export type ObjectId = z.infer<typeof objectIdSchema>;
export type AccountId = z.infer<typeof accountIdSchema>;

export const cryptoVersion = 1 as const;
export const cipherName = "AES-256-GCM" as const;
export const kdfName = "Argon2id" as const;
export const kdfVersion = 19 as const;

export const kdfParametersSchema = z
  .object({
    algorithm: z.literal(kdfName),
    version: z.literal(kdfVersion),
    memoryKiB: z
      .number()
      .int()
      .min(64 * 1024)
      .max(256 * 1024),
    iterations: z.number().int().min(3).max(10),
    parallelism: z.number().int().min(1).max(4),
    outputBytes: z.literal(32),
  })
  .strict();

export type KdfParameters = z.infer<typeof kdfParametersSchema>;

export const defaultKdfParameters: KdfParameters = {
  algorithm: kdfName,
  version: kdfVersion,
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 4,
  outputBytes: 32,
};

const encodedBytesSchema = z
  .string()
  .min(1)
  .max(64 * 1024 * 1024)
  .regex(/^[A-Za-z0-9_-]+$/);
const nonceSchema = z
  .string()
  .length(16)
  .regex(/^[A-Za-z0-9_-]+$/);
const saltSchema = z
  .string()
  .length(22)
  .regex(/^[A-Za-z0-9_-]+$/);

const cipherHeaderSchema = z
  .object({
    version: z.literal(cryptoVersion),
    cipher: z.literal(cipherName),
    nonce: nonceSchema,
    ciphertext: encodedBytesSchema,
  })
  .strict();

export const keyEnvelopeSchema = cipherHeaderSchema
  .extend({
    purpose: z.enum(["master", "recovery"]),
    vaultId: vaultIdSchema,
    keyRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    kdf: kdfParametersSchema,
    salt: saltSchema,
  })
  .strict();

export type KeyEnvelope = z.infer<typeof keyEnvelopeSchema>;

export const encryptedObjectSchema = cipherHeaderSchema
  .extend({
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    objectId: objectIdSchema,
    kind: z.enum(["record", "folder"]),
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export type EncryptedObject = z.infer<typeof encryptedObjectSchema>;

export function keyEnvelopeAad(
  envelope: Pick<
    KeyEnvelope,
    "purpose" | "vaultId" | "keyRevision" | "kdf" | "salt"
  >,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify([
      "keyora-key-envelope",
      cryptoVersion,
      envelope.purpose,
      envelope.vaultId,
      envelope.keyRevision,
      envelope.kdf.algorithm,
      envelope.kdf.version,
      envelope.kdf.memoryKiB,
      envelope.kdf.iterations,
      envelope.kdf.parallelism,
      envelope.kdf.outputBytes,
      envelope.salt,
    ]),
  );
}

export function objectAad(
  object: Pick<
    EncryptedObject,
    "vaultId" | "generationId" | "objectId" | "kind" | "revision"
  >,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify([
      "keyora-object",
      cryptoVersion,
      object.vaultId,
      object.generationId,
      object.objectId,
      object.kind,
      object.revision,
    ]),
  );
}
