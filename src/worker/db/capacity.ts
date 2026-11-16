import type { D1Database } from "@cloudflare/workers-types";
import {
  type ObjectBatchChange,
  type ObjectMutation,
  VAULT_LIMITS,
  type VaultSnapshot,
} from "../../contracts/vault";
import type { AccountId } from "../../core/crypto/protocol";
import { commitObjectMutation, VaultConflictError } from "./mutations";
import { readReceipt } from "./receipts";
import { readVaultSnapshot } from "./snapshot";

export class VaultCapacityError extends Error {
  constructor() {
    super("Vault capacity exceeded.");
    this.name = "VaultCapacityError";
  }
}

export function assertVaultCapacity(
  snapshot: VaultSnapshot,
  changes: ObjectBatchChange[],
) {
  if (changes.every((change) => change.kind === "delete")) return;
  const objects = new Map(
    snapshot.objects.map((object) => [object.objectId, object]),
  );
  for (const change of changes) {
    if (change.kind === "delete") objects.delete(change.objectId);
    else {
      if (change.object.ciphertext.length > VAULT_LIMITS.objectCiphertextBytes)
        throw new VaultCapacityError();
      objects.set(change.object.objectId, change.object);
    }
  }
  let records = 0;
  let folders = 0;
  let bytes = 0;
  for (const object of objects.values()) {
    if (object.kind === "record") records++;
    else folders++;
    bytes += object.ciphertext.length + object.nonce.length;
  }
  if (
    records > VAULT_LIMITS.records ||
    folders > VAULT_LIMITS.folders ||
    bytes > VAULT_LIMITS.activeCiphertextBytes
  )
    throw new VaultCapacityError();
}

export async function commitProductionObjectMutation(
  db: D1Database,
  accountId: AccountId,
  command: ObjectMutation,
) {
  if (await readReceipt(db, accountId, command.requestId))
    return commitObjectMutation(db, accountId, command);
  try {
    const snapshot = await readVaultSnapshot(db, accountId);
    if (
      !snapshot ||
      snapshot.vaultId !== command.object.vaultId ||
      snapshot.generationId !== command.object.generationId ||
      snapshot.vaultRevision !== command.expectedVaultRevision ||
      snapshot.keyRevision !== command.expectedKeyRevision
    )
      throw new VaultConflictError();
    const prior = snapshot.objects.find(
      (object) => object.objectId === command.object.objectId,
    );
    if ((prior?.revision ?? null) !== command.expectedObjectRevision)
      throw new VaultConflictError();
    assertVaultCapacity(snapshot, [
      {
        kind: "put",
        expectedObjectRevision: command.expectedObjectRevision,
        object: command.object,
        deletedAt: null,
      },
    ]);
  } catch (error) {
    if (await readReceipt(db, accountId, command.requestId))
      return commitObjectMutation(db, accountId, command);
    throw error;
  }
  return commitObjectMutation(db, accountId, command);
}
