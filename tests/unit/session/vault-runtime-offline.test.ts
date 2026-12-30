import { expect, it, vi } from "vitest";
import type { z } from "zod";
import {
  VaultHttpError,
  type VaultTransport,
} from "../../../src/adapters/http/vault/client";
import type { restoreChunkSchema } from "../../../src/contracts/restore";
import {
  type AccountVault,
  accountVaultSchema,
  type ObjectBatch,
} from "../../../src/contracts/vault";
import type { VaultTask } from "../../../src/contracts/vault-worker";
import { randomBytes } from "../../../src/core/crypto/aead";
import { encodeBase64Url, encodeUtf8 } from "../../../src/core/crypto/encoding";
import { objectIdSchema } from "../../../src/core/crypto/protocol";
import {
  createSnapshotCache,
  type SnapshotCacheStorage,
} from "../../../src/core/vault/snapshot-cache";
import { createVaultRuntime } from "../../../src/web/session/vault-runtime";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const EMAIL = "member@example.com";
const header = accountVaultSchema.parse({
  vaultId: fixture.command.vaultId,
  generationId: fixture.command.generationId,
  vaultRevision: 0,
  keyRevision: 1,
  masterEnvelope: fixture.command.masterEnvelope,
  recoveryEnvelope: fixture.command.recoveryEnvelope,
  objects: [],
  trash: [],
});
const save: VaultTask = {
  kind: "apply",
  intent: {
    kind: "save-record",
    id: objectIdSchema.parse("record-offline"),
    baseRevision: null,
    baseGenerationId: header.generationId,
    baseKeyRevision: 1,
    draft: {
      name: "离线测试账号",
      username: "offline@example.com",
      password: "fictional-offline-record-secret",
      website: "https://example.com",
      notes: "",
      folderId: null,
      favorite: false,
    },
  },
};
function unlockTask(): VaultTask {
  return {
    kind: "unlock",
    accountEmail: EMAIL,
    masterPassword: fixture.masterPassword,
  };
}
function memoryStorage(): SnapshotCacheStorage & {
  readBack(email: string): { snapshot: unknown; savedAt: number } | null;
} {
  const snapshots = new Map<string, { snapshot: unknown; savedAt: number }>();
  let lastEmail: string | null = null;
  return {
    async get(accountEmail) {
      return snapshots.get(accountEmail) ?? null;
    },
    async set(accountEmail, snapshot, savedAt) {
      snapshots.set(accountEmail, { snapshot, savedAt });
      lastEmail = accountEmail;
    },
    async remove(accountEmail) {
      snapshots.delete(accountEmail);
      if (lastEmail === accountEmail) lastEmail = null;
    },
    async getLastEmail() {
      return lastEmail;
    },
    readBack(accountEmail) {
      return snapshots.get(accountEmail) ?? null;
    },
  };
}
function server(
  initial: AccountVault | null,
  options?: {
    rotateKeys?: VaultTransport["rotateKeys"];
    restore?: VaultTransport["restore"];
  },
) {
  let current: AccountVault | null = initial;
  let snapshotError: Error | null = null;
  const posted: ObjectBatch[] = [];
  const transport: VaultTransport = {
    restore: options?.restore ?? ({} as VaultTransport["restore"]),
    rotateKeys:
      options?.rotateKeys ??
      (async () => {
        throw new Error("not used");
      }),
    deleteAccount: async () => {
      throw new Error("not used");
    },
    snapshot: async () => {
      if (snapshotError) throw snapshotError;
      return current;
    },
    create: async (command) => ({
      kind: "vault-created",
      requestId: command.requestId,
      vaultId: command.vaultId,
      generationId: command.generationId,
      vaultRevision: 0,
      keyRevision: 1,
    }),
    batch: async (command) => {
      posted.push(command);
      current = accountVaultSchema.parse({
        ...header,
        vaultRevision: command.expectedVaultRevision + 1,
        objects: command.changes.flatMap((change) =>
          change.kind === "put" ? [change.object] : [],
        ),
      });
      return {
        kind: "batch-committed",
        requestId: command.requestId,
        generationId: command.generationId,
        vaultRevision: command.expectedVaultRevision + 1,
        changedCount: command.changes.length,
      };
    },
    receipt: async () => null,
  };
  return {
    transport,
    posted,
    current: () => current,
    goOffline() {
      snapshotError = new VaultHttpError(
        "unavailable",
        "连接中断，请联网后重新读取密码库。",
      );
    },
    goOnline() {
      snapshotError = null;
    },
    set(value: AccountVault | null) {
      current = value;
    },
  };
}
const run = (runtime: ReturnType<typeof createVaultRuntime>, task: VaultTask) =>
  runtime.execute(crypto.randomUUID(), task);
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

it("caches the fresh snapshot after an online unlock", async () => {
  const store = memoryStorage();
  const cache = createSnapshotCache(store);
  const target = server(header);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  await vi.waitFor(() => {
    expect(store.readBack(EMAIL)).not.toBeNull();
  });
  expect(await store.getLastEmail()).toBe(EMAIL);
  runtime.dispose();
});

it("unlocks offline from the cached snapshot and blocks writes", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const batchSpy = vi.spyOn(target.transport, "batch");
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, unlockTask());
  expect(reply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "open", write: "idle" },
  });
  expect(batchSpy).not.toHaveBeenCalled();
  const attempt = await run(runtime, save);
  expect(attempt).toMatchObject({ kind: "error", code: "unavailable" });
  expect(batchSpy).not.toHaveBeenCalled();
  runtime.dispose();
});

it("fails closed offline when no snapshot has ever been cached", async () => {
  const cache = createSnapshotCache(memoryStorage());
  const target = server(header);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, unlockTask());
  expect(reply).toMatchObject({ kind: "error", code: "unavailable" });
  runtime.dispose();
});

it("clears the offline marker after connectivity returns", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  target.goOnline();
  target.set(header);
  const refreshReply = await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  expect(refreshReply).toMatchObject({
    kind: "result",
    view: { kind: "open" },
  });
  expect((refreshReply as { offline?: unknown }).offline).toBeUndefined();
  const saveReply = await run(runtime, save);
  expect(saveReply).toMatchObject({
    kind: "result",
    view: { kind: "open", write: "idle" },
  });
  expect(target.posted).toHaveLength(1);
  runtime.dispose();
});

it("keeps the unlocked session when a background refresh goes offline", async () => {
  const cache = createSnapshotCache(memoryStorage());
  const target = server(header);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  target.goOffline();
  const reply = await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  expect(reply).toMatchObject({
    kind: "result",
    view: { kind: "open", write: "idle" },
  });
  runtime.dispose();
});

it("presents the cached snapshot as locked for offline inspection", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, {
    kind: "inspect",
    accountEmail: EMAIL,
  });
  expect(reply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "locked" },
  });
  runtime.dispose();
});

it("clears the cached snapshot when the vault disappears server-side", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  await flush();
  expect(store.readBack(EMAIL)).toBeNull();
  expect(await store.getLastEmail()).toBeNull();
  runtime.dispose();
});

it("still rejects a wrong master password against the cached snapshot", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  target.goOffline();
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const reply = await run(runtime, {
    kind: "unlock",
    accountEmail: EMAIL,
    masterPassword: "definitely-not-the-master-password",
  });
  expect(reply).toMatchObject({
    kind: "error",
    code: "invalid",
    view: { kind: "locked" },
  });
  runtime.dispose();
});

it("serves preferCache inspect and unlock with zero network requests", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(null);
  const snapshotSpy = vi.spyOn(target.transport, "snapshot");
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const inspectReply = await run(runtime, {
    kind: "inspect",
    accountEmail: EMAIL,
    preferCache: true,
  });
  expect(inspectReply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "locked" },
  });
  const unlockReply = await run(runtime, {
    kind: "unlock",
    accountEmail: EMAIL,
    masterPassword: fixture.masterPassword,
    preferCache: true,
  });
  expect(unlockReply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "open", write: "idle" },
  });
  expect(snapshotSpy).not.toHaveBeenCalled();
  expect(target.posted).toHaveLength(0);
  runtime.dispose();
});

it("serves preferCache biometric unlock with zero network requests", async () => {
  const store = memoryStorage();
  const cache = createSnapshotCache(store);
  const target = server(header);
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  const secret = encodeBase64Url(randomBytes(32));
  const wrapped = await run(runtime, {
    kind: "wrap-biometric-key",
    mode: "webauthn-uv-key",
    accountEmail: EMAIL,
    credentialId: "fictional-biometric-credential-id",
    wrappingSecret: secret,
  });
  if (wrapped.kind !== "biometric-key-wrapped")
    throw new Error("unexpected reply");
  const envelope = wrapped.envelope;
  runtime.dispose();
  await vi.waitFor(() => {
    expect(store.readBack(EMAIL)).not.toBeNull();
  });

  const offlineTarget = server(null);
  offlineTarget.goOffline();
  const snapshotSpy = vi.spyOn(offlineTarget.transport, "snapshot");
  const offlineRuntime = createVaultRuntime(
    offlineTarget.transport,
    Date.now,
    cache,
  );
  const reply = await run(offlineRuntime, {
    kind: "unlock-biometric",
    accountEmail: EMAIL,
    envelope,
    wrappingSecret: secret,
    preferCache: true,
  });
  expect(reply).toMatchObject({
    kind: "result",
    offline: { savedAt: expect.any(Number) },
    view: { kind: "open", write: "idle" },
  });
  expect(snapshotSpy).not.toHaveBeenCalled();
  offlineRuntime.dispose();
}, 30_000);

it("clears the cached snapshot after a confirmed key change", async () => {
  const store = memoryStorage();
  const cache = createSnapshotCache(store);
  const target = server(header, {
    rotateKeys: async (command) => ({
      kind: "vault-keys-rotated",
      requestId: command.requestId,
      vaultId: command.vaultId,
      generationId: command.generationId,
      keyRevision: command.expectedKeyRevision + 1,
    }),
  });
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  await vi.waitFor(() => {
    expect(store.readBack(EMAIL)).not.toBeNull();
  });
  const prepared = await run(runtime, {
    kind: "prepare-key-change",
    method: "master",
    currentSecret: fixture.masterPassword,
    newMaster: "a-fictional-new-master-password",
  });
  if (prepared.kind !== "key-change-prepared")
    throw new Error("unexpected reply");
  const confirmed = await run(runtime, {
    kind: "confirm-key-change",
    accountPassword: "fictional-account-password",
    recoverySuffix: prepared.recoveryKey.slice(-8),
  });
  expect(confirmed).toMatchObject({
    kind: "result",
    view: { kind: "locked" },
  });
  expect(store.readBack(EMAIL)).toBeNull();
  expect(await store.getLastEmail()).toBeNull();
  runtime.dispose();
});

function restoreManifest(chunks: Array<z.infer<typeof restoreChunkSchema>>) {
  return chunks.flatMap((chunk) =>
    chunk.objects.map((object) => ({
      objectId: object.objectId,
      kind: object.kind,
      revision: object.revision,
      nonce: object.nonce,
      ciphertext: object.ciphertext,
    })),
  );
}

async function restoreDigest(
  chunks: Array<z.infer<typeof restoreChunkSchema>>,
) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encodeUtf8(JSON.stringify(restoreManifest(chunks))).slice().buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

it("refreshes the cached snapshot after a successful backup restore", async () => {
  const store = memoryStorage();
  const cache = createSnapshotCache(store);
  const uploaded: Array<z.infer<typeof restoreChunkSchema>> = [];
  const restoreMock: VaultTransport["restore"] = {
    start: async (requested) => ({
      generationId: requested,
      expectedVaultRevision: 1,
      expectedKeyRevision: 1,
    }),
    upload: async (requested, chunk) => {
      uploaded.push(chunk);
      return {
        generationId: requested,
        chunkId: chunk.chunkId,
        stagingRevision: chunk.expectedStagingRevision + 1,
        objectCount: chunk.objects.length,
      };
    },
    freeze: async (requested) => {
      const manifest = restoreManifest(uploaded);
      return {
        generationId: requested,
        manifestDigest: await restoreDigest(uploaded),
        objectCount: manifest.length,
      };
    },
    commit: async (requested, command) => {
      const manifest = restoreManifest(uploaded);
      target.set(
        accountVaultSchema.parse({
          ...header,
          generationId: requested,
          vaultRevision: command.expectedVaultRevision + 1,
          objects: uploaded.flatMap((chunk) => chunk.objects),
          trash: uploaded.flatMap((chunk) => chunk.trash),
        }),
      );
      return {
        requestId: command.requestId,
        generationId: requested,
        vaultRevision: command.expectedVaultRevision + 1,
        manifestDigest: command.manifestDigest,
        objectCount: manifest.length,
      };
    },
  };
  const target = server(header, { restore: restoreMock });
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, unlockTask());
  await run(runtime, save);
  const exported = await run(runtime, {
    kind: "export-backup",
    masterPassword: fixture.masterPassword,
    passphrase: "fictional-backup-passphrase",
  });
  if (exported.kind !== "backup") throw new Error("unexpected reply");
  const preview = await run(runtime, {
    kind: "preview-backup",
    file: exported.encryptedFile,
    masterPassword: fixture.masterPassword,
    passphrase: "fictional-backup-passphrase",
  });
  if (preview.kind !== "backup-preview") throw new Error("unexpected reply");
  const restored = await run(runtime, {
    kind: "restore-backup",
    generationId: preview.generationId,
  });
  expect(restored).toMatchObject({
    kind: "result",
    view: { kind: "open", write: "idle" },
  });
  await vi.waitFor(() => {
    const cached = store.readBack(EMAIL);
    expect(cached).not.toBeNull();
    const cachedSnapshot = cached?.snapshot as
      | { generationId?: string; objects?: unknown[] }
      | undefined;
    expect(cachedSnapshot?.generationId).toBe(preview.generationId);
    expect(cachedSnapshot?.objects).toHaveLength(1);
  });
  runtime.dispose();
}, 30_000);

it("manual recheck/refresh probes the server even after an offline inspect", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(header);
  const snapshotSpy = vi.spyOn(target.transport, "snapshot");
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  const offlineInspect = await run(runtime, {
    kind: "inspect",
    accountEmail: EMAIL,
    preferCache: true,
  });
  expect(offlineInspect).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "locked" },
  });
  expect(snapshotSpy).not.toHaveBeenCalled();

  const onlineRefresh = await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  expect(snapshotSpy).toHaveBeenCalledTimes(1);
  expect(snapshotSpy).toHaveBeenCalledWith({
    timeoutMs: 4000,
    retry: false,
  });
  expect(onlineRefresh).toMatchObject({
    kind: "result",
    view: { kind: "locked" },
  });
  expect((onlineRefresh as { offline?: unknown }).offline).toBeUndefined();
  runtime.dispose();
});

it("uses a short non-retrying probe timeout when refreshing an unlocked offline vault", async () => {
  const store = memoryStorage();
  await store.set(EMAIL, header, 1700000000000);
  const cache = createSnapshotCache(store);
  const target = server(header);
  const snapshotSpy = vi.spyOn(target.transport, "snapshot");
  const runtime = createVaultRuntime(target.transport, Date.now, cache);
  await run(runtime, {
    kind: "unlock",
    accountEmail: EMAIL,
    masterPassword: fixture.masterPassword,
    preferCache: true,
  });
  expect(snapshotSpy).not.toHaveBeenCalled();

  target.goOffline();
  const reply = await run(runtime, {
    kind: "refresh",
    cleanup: false,
    accountEmail: EMAIL,
  });
  expect(snapshotSpy).toHaveBeenCalledTimes(1);
  expect(snapshotSpy).toHaveBeenCalledWith({
    timeoutMs: 4000,
    retry: false,
  });
  expect(reply).toMatchObject({
    kind: "result",
    offline: { savedAt: 1700000000000 },
    view: { kind: "open", write: "idle" },
  });
  runtime.dispose();
});
