import type { z } from "zod";
import type { restoreChunkSchema } from "../../contracts/restore";
import {
  type AccountVault,
  trashMetadataSchema,
  VAULT_LIMITS,
} from "../../contracts/vault";
import { encodeUtf8 } from "../../core/crypto/encoding";
import { generationIdSchema, objectIdSchema } from "../../core/crypto/protocol";
import { encryptObject } from "../../core/crypto/vault";
import { RETENTION_MS, type VaultData } from "../../core/domain/vault";

export async function prepareRestore(
  data: VaultData,
  base: AccountVault,
  vaultKey: Uint8Array,
  alive: () => void,
) {
  const generationId = generationIdSchema.parse(crypto.randomUUID());
  const entries = [
    ...data.records.map((value) => ({
      kind: "record" as const,
      revision: value.revision,
      deletedAt: value.deletedAt,
      value,
    })),
    ...data.folders.map((value) => ({
      kind: "folder" as const,
      revision: 1,
      deletedAt: null,
      value,
    })),
  ];
  entries.sort((a, b) =>
    a.value.id < b.value.id ? -1 : a.value.id > b.value.id ? 1 : 0,
  );
  if (new Set(entries.map(({ value }) => value.id)).size !== entries.length)
    throw new TypeError("Duplicate object ID.");
  type Chunk = z.infer<typeof restoreChunkSchema>;
  const chunks: Chunk[] = [];
  const manifest = [];
  let ciphertextBytes = 0;
  let chunk: Chunk = {
    chunkId: "0",
    expectedStagingRevision: 0,
    objects: [],
    trash: [],
  };
  let bodyBytes = 0;
  for (const { kind, revision, deletedAt, value } of entries) {
    alive();
    const objectId = objectIdSchema.parse(value.id);
    const object = await encryptObject({
      generationId,
      vaultKey,
      vaultId: base.vaultId,
      objectId,
      kind,
      revision,
      plaintext: encodeUtf8(JSON.stringify(value)),
    });
    ciphertextBytes += object.ciphertext.length;
    if (
      object.ciphertext.length > VAULT_LIMITS.objectCiphertextBytes ||
      ciphertextBytes > VAULT_LIMITS.activeCiphertextBytes
    )
      throw new RangeError("Restore exceeds vault capacity.");
    const metadata =
      deletedAt === null
        ? null
        : trashMetadataSchema.parse({
            objectId,
            deletedAt,
            purgeAt: deletedAt + RETENTION_MS,
          });
    const entryBytes =
      JSON.stringify(object).length +
      (metadata ? JSON.stringify(metadata).length : 0) +
      2;
    if (chunk.objects.length === 100 || bodyBytes + entryBytes > 250 * 1024) {
      chunks.push(chunk);
      chunk = {
        chunkId: String(chunks.length),
        expectedStagingRevision: chunks.length,
        objects: [],
        trash: [],
      };
      bodyBytes = 0;
    }
    chunk.objects.push(object);
    if (metadata) chunk.trash.push(metadata);
    bodyBytes += entryBytes;
    manifest.push({
      objectId,
      kind,
      revision,
      nonce: object.nonce,
      ciphertext: object.ciphertext,
    });
  }
  if (chunk.objects.length) chunks.push(chunk);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encodeUtf8(JSON.stringify(manifest)).slice().buffer,
  );
  alive();
  return {
    generationId,
    chunks,
    objectCount: entries.length,
    manifestDigest: Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
    baseGenerationId: base.generationId,
    expectedVaultRevision: base.vaultRevision,
    expectedKeyRevision: base.keyRevision,
  };
}
