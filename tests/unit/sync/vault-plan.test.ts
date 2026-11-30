import { expect, it } from "vitest";
import { accountVaultSchema } from "../../../src/contracts/vault";
import {
  encryptedObjectSchema,
  generationIdSchema,
  objectIdSchema,
} from "../../../src/core/crypto/protocol";
import {
  RETENTION_MS,
  selectRecords,
  type VaultData,
  type VaultRecord,
} from "../../../src/core/domain/vault";
import { DraftConflict, planVaultIntent } from "../../../src/core/sync/plan";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const now = 1800000000000;
const record = (id: string, deletedAt: number | null = null): VaultRecord => ({
  id,
  name: id,
  username: "",
  password: "fictional-record-password",
  website: "",
  notes: "",
  folderId: "folder-unit",
  favorite: false,
  revision: 3,
  deletedAt,
});
function snapshot(data: VaultData, vaultRevision = 7) {
  return accountVaultSchema.parse({
    vaultId: fixture.command.vaultId,
    generationId: fixture.command.generationId,
    vaultRevision,
    keyRevision: 1,
    masterEnvelope: fixture.command.masterEnvelope,
    recoveryEnvelope: fixture.command.recoveryEnvelope,
    objects: [
      ...data.records.map((value) => ({
        id: value.id,
        kind: "record",
        revision: value.revision,
      })),
      ...data.folders.map((value) => ({
        id: value.id,
        kind: "folder",
        revision: 2,
      })),
    ].map((value) =>
      encryptedObjectSchema.parse({
        version: 1,
        cipher: "AES-256-GCM",
        vaultId: fixture.command.vaultId,
        generationId: fixture.command.generationId,
        objectId: value.id,
        kind: value.kind,
        revision: value.revision,
        nonce: "AAAAAAAAAAAAAAAA",
        ciphertext: "AAAAAAAAAAAAAAAAAAAAAA",
      }),
    ),
    trash: data.records.flatMap((value) =>
      value.deletedAt === null
        ? []
        : [
            {
              objectId: value.id,
              deletedAt: value.deletedAt,
              purgeAt: value.deletedAt + RETENTION_MS,
            },
          ],
    ),
  });
}
it("lists a newly edited record before older records regardless of name or revision", () => {
  const edited = { ...record("z-newest"), revision: 1 };
  const data: VaultData = {
    folders: [{ id: "folder-unit", name: "工作" }],
    records: [
      { ...record("a-older"), revision: 50, modifiedAt: now - 1 },
      record("b-legacy"),
      edited,
    ],
  };
  const header = snapshot(data);
  const plan = planVaultIntent(
    data,
    header,
    {
      kind: "save-record",
      id: objectIdSchema.parse(edited.id),
      baseRevision: edited.revision,
      baseGenerationId: header.generationId,
      baseKeyRevision: header.keyRevision,
      draft: {
        name: edited.name,
        username: edited.username,
        password: edited.password,
        website: edited.website,
        notes: "edited",
        folderId: edited.folderId,
        favorite: edited.favorite,
      },
    },
    now,
  );
  expect(plan.puts).toMatchObject([{ value: { modifiedAt: now } }]);
  expect(selectRecords(plan.data, "all", "").map(({ id }) => id)).toEqual([
    "z-newest",
    "a-older",
    "b-legacy",
  ]);
});

it("renames only the folder object and rejects a stale folder revision", () => {
  const data: VaultData = {
    folders: [{ id: "folder-unit", name: "工作" }],
    records: [record("record-unit")],
  };
  const header = snapshot(data);
  const intent = {
    kind: "rename-folder",
    id: objectIdSchema.parse("folder-unit"),
    name: "团队",
    baseRevision: 2,
    baseGenerationId: header.generationId,
  } as const;
  const plan = planVaultIntent(data, header, intent, now);
  expect(plan.data.records).toEqual(data.records);
  expect(plan.puts).toMatchObject([
    {
      kind: "folder",
      id: intent.id,
      expectedRevision: 2,
      revision: 3,
      value: { id: intent.id, name: "团队" },
    },
  ]);
  expect(plan.deletes).toEqual([]);
  expect(() =>
    planVaultIntent(data, header, { ...intent, baseRevision: 1 }, now),
  ).toThrow(DraftConflict);
});

it("plans one atomic folder removal with all 1000 active and trashed references uncategorized", () => {
  const data: VaultData = {
    folders: [{ id: "folder-unit", name: "工作" }],
    records: Array.from({ length: 1000 }, (_, index) =>
      record(`record-${index}`, index % 2 === 0 ? null : now - 1000),
    ),
  };
  const header = snapshot(data);
  const plan = planVaultIntent(
    data,
    header,
    {
      kind: "delete-folder",
      id: objectIdSchema.parse("folder-unit"),
      baseVaultRevision: 7,
    },
    now,
  );
  expect(plan.puts).toHaveLength(1000);
  expect(plan.deletes).toEqual([
    {
      kind: "delete",
      objectId: "folder-unit",
      objectKind: "folder",
      expectedObjectRevision: 2,
    },
  ]);
  expect(plan.data.folders).toEqual([]);
  expect(
    plan.data.records.every(
      (value) => value.folderId === null && value.revision === 4,
    ),
  ).toBe(true);
  expect(plan.data.records[1]?.deletedAt).toBe(now - 1000);
  expect(data.records[0]?.folderId).toBe("folder-unit");
  expect(() =>
    planVaultIntent(
      data,
      header,
      {
        kind: "delete-folder",
        id: objectIdSchema.parse("folder-unit"),
        baseVaultRevision: 6,
      },
      now,
    ),
  ).toThrow(DraftConflict);
});
it("expires only due trash and produces no changes when repeated on the resulting library", () => {
  const data: VaultData = {
    folders: [{ id: "folder-unit", name: "工作" }],
    records: [
      record("active"),
      record("due", now - RETENTION_MS),
      record("retained", now - RETENTION_MS + 1),
    ],
  };
  const first = planVaultIntent(
    data,
    snapshot(data),
    { kind: "clean-expired" },
    now,
  );
  expect(first.data.records.map((value) => value.id)).toEqual([
    "active",
    "retained",
  ]);
  expect(first.deletes.map((value) => value.objectId)).toEqual(["due"]);
  const again = planVaultIntent(
    first.data,
    snapshot(first.data, 8),
    { kind: "clean-expired" },
    now,
  );
  expect(again.puts).toEqual([]);
  expect(again.deletes).toEqual([]);
});
it("refuses restore at or beyond the deadline and refuses renewing an existing trash lifetime", () => {
  const data: VaultData = {
    folders: [{ id: "folder-unit", name: "工作" }],
    records: [
      record("active"),
      record("due", now - RETENTION_MS),
      record("retained", now - RETENTION_MS + 1),
    ],
  };
  const header = snapshot(data);
  for (const id of ["active", "due"])
    expect(() =>
      planVaultIntent(
        data,
        header,
        { kind: "restore", id: objectIdSchema.parse(id), baseRevision: 3 },
        now,
      ),
    ).toThrow(DraftConflict);
  expect(() =>
    planVaultIntent(
      data,
      header,
      { kind: "trash", id: objectIdSchema.parse("retained"), baseRevision: 3 },
      now,
    ),
  ).toThrow(DraftConflict);
  const restored = planVaultIntent(
    data,
    header,
    { kind: "restore", id: objectIdSchema.parse("retained"), baseRevision: 3 },
    now,
  );
  expect(
    restored.data.records.find((value) => value.id === "retained"),
  ).toMatchObject({ deletedAt: null, revision: 4 });
});
it("never rebases a stale captured edit or one from another generation", () => {
  const current = record("record-unit");
  const data: VaultData = {
    folders: [{ id: "folder-unit", name: "工作" }],
    records: [current],
  };
  const header = snapshot(data);
  const draft = {
    name: "保留的修改",
    password: current.password,
    username: "",
    website: "",
    notes: "",
    favorite: false,
    folderId: "folder-unit",
  };
  expect(() =>
    planVaultIntent(
      data,
      header,
      {
        kind: "save-record",
        id: objectIdSchema.parse(current.id),
        draft,
        baseRevision: 2,
        baseGenerationId: header.generationId,
        baseKeyRevision: 1,
      },
      now,
    ),
  ).toThrow(DraftConflict);
  expect(() =>
    planVaultIntent(
      data,
      header,
      {
        kind: "save-record",
        id: objectIdSchema.parse(current.id),
        draft,
        baseRevision: 3,
        baseGenerationId: generationIdSchema.parse(crypto.randomUUID()),
        baseKeyRevision: 1,
      },
      now,
    ),
  ).toThrow(DraftConflict);
});
