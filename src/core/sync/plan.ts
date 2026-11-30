import type { AccountVault } from "../../contracts/vault";
import type { VaultIntent } from "../../contracts/vault-worker";
import { type ObjectId, objectIdSchema } from "../crypto/protocol";
import {
  RETENTION_MS,
  type VaultData,
  type VaultRecord,
  vaultDataSchema,
  withoutFolder,
} from "../domain/vault";

export class DraftConflict extends Error {}
export type PlainPut = {
  kind: "record" | "folder";
  id: ObjectId;
  expectedRevision: number | null;
  revision: number;
  value: VaultRecord | VaultData["folders"][number];
  deletedAt: number | null;
};
export function planVaultIntent(
  data: VaultData,
  snapshot: AccountVault,
  intent: VaultIntent,
  now: number,
) {
  let records = [...data.records];
  let folders = [...data.folders];
  switch (intent.kind) {
    case "save-record": {
      const current = records.find((record) => record.id === intent.id);
      if (
        intent.baseGenerationId !== snapshot.generationId ||
        intent.baseKeyRevision !== snapshot.keyRevision ||
        (current?.revision ?? null) !== intent.baseRevision ||
        current?.deletedAt != null
      )
        throw new DraftConflict();
      const record = {
        ...intent.draft,
        id: intent.id,
        revision: (intent.baseRevision ?? 0) + 1,
        deletedAt: null,
        modifiedAt: now,
      };
      records = current
        ? records.map((item) => (item.id === intent.id ? record : item))
        : [record, ...records];
      break;
    }
    case "import-browser-csv": {
      if (
        intent.baseGenerationId !== snapshot.generationId ||
        intent.baseKeyRevision !== snapshot.keyRevision
      )
        throw new DraftConflict();

      const credentialKey = (
        record: Pick<VaultRecord, "website" | "username" | "password">,
      ) => JSON.stringify([record.website, record.username, record.password]);
      const seen = new Set(
        records
          .filter((record) => record.deletedAt === null)
          .map(credentialKey),
      );
      for (const credential of intent.credentials) {
        const identity = credentialKey(credential);
        if (seen.has(identity)) continue;
        seen.add(identity);
        records.push({
          ...credential,
          id: crypto.randomUUID(),
          revision: 1,
          deletedAt: null,
          folderId: null,
          favorite: false,
          modifiedAt: now,
        });
      }
      break;
    }
    case "favorite":
    case "trash":
    case "restore":
    case "purge": {
      const current = records.find((record) => record.id === intent.id);
      if (!current || current.revision !== intent.baseRevision)
        throw new DraftConflict();
      if (intent.kind === "trash" && current.deletedAt !== null)
        throw new DraftConflict();
      if (intent.kind === "favorite" && current.deletedAt !== null)
        throw new DraftConflict();
      if (
        intent.kind === "restore" &&
        (current.deletedAt === null || current.deletedAt + RETENTION_MS <= now)
      )
        throw new DraftConflict();
      if (intent.kind === "purge") {
        if (current.deletedAt === null) throw new DraftConflict();
        records = records.filter((record) => record.id !== intent.id);
      } else {
        const updated = {
          ...current,
          revision: current.revision + 1,
          modifiedAt: now,
        };
        if (intent.kind === "favorite") updated.favorite = !updated.favorite;
        if (intent.kind === "trash") updated.deletedAt = now;
        if (intent.kind === "restore") updated.deletedAt = null;
        records = records.map((record) =>
          record.id === intent.id ? updated : record,
        );
      }
      break;
    }
    case "create-folder":
      folders.push({
        id: crypto.randomUUID(),
        name: intent.name,
        ...(intent.color && intent.color !== "default"
          ? { color: intent.color }
          : {}),
      });
      break;
    case "rename-folder": {
      const current = snapshot.objects.find(
        (object) => object.objectId === intent.id && object.kind === "folder",
      );
      if (
        intent.baseGenerationId !== snapshot.generationId ||
        current?.revision !== intent.baseRevision ||
        !folders.some((folder) => folder.id === intent.id)
      )
        throw new DraftConflict();
      folders = folders.map((folder) =>
        folder.id === intent.id
          ? {
              ...folder,
              name: intent.name,
              color:
                intent.color === "default"
                  ? undefined
                  : (intent.color ?? folder.color),
            }
          : folder,
      );
      break;
    }
    case "delete-folder":
      if (
        snapshot.vaultRevision !== intent.baseVaultRevision ||
        !folders.some((folder) => folder.id === intent.id)
      )
        throw new DraftConflict();
      ({ folders, records } = withoutFolder(
        { folders, records },
        intent.id,
        now,
      ));
      break;
    case "clean-expired":
      records = records.filter(
        (record) =>
          record.deletedAt === null || record.deletedAt + RETENTION_MS > now,
      );
      break;
    default: {
      const unreachable: never = intent;
      throw new Error(String(unreachable));
    }
  }
  const next = vaultDataSchema.parse({ records, folders });
  const metadata = new Map(
    snapshot.objects.map((object) => [String(object.objectId), object]),
  );
  const previous = new Map<string, VaultRecord | VaultData["folders"][number]>([
    ...data.records.map((record) => [record.id, record] as const),
    ...data.folders.map((folder) => [folder.id, folder] as const),
  ]);
  const puts: PlainPut[] = [];
  for (const [kind, values] of [
    ["record", next.records],
    ["folder", next.folders],
  ] as const) {
    for (const value of values) {
      const old = previous.get(value.id);
      if (old && JSON.stringify(old) === JSON.stringify(value)) continue;
      const object = metadata.get(value.id);
      const revision = (object?.revision ?? 0) + 1;
      puts.push({
        kind,
        id: objectIdSchema.parse(value.id),
        expectedRevision: object?.revision ?? null,
        revision,
        value,
        deletedAt: "deletedAt" in value ? value.deletedAt : null,
      });
    }
  }
  const remaining = new Set([
    ...next.records.map((record) => record.id),
    ...next.folders.map((folder) => folder.id),
  ]);
  const deletes = snapshot.objects
    .filter((object) => !remaining.has(object.objectId))
    .map((object) => ({
      kind: "delete" as const,
      objectId: object.objectId,
      objectKind: object.kind,
      expectedObjectRevision: object.revision,
    }));
  return { data: next, puts, deletes };
}
