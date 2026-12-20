import { expect, it } from "vitest";
import { accountVaultSchema } from "../../../src/contracts/vault";
import {
  createSnapshotCache,
  type SnapshotCacheStorage,
} from "../../../src/core/vault/snapshot-cache";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const EMAIL = "Member@Example.com ";
const snapshot = accountVaultSchema.parse({
  vaultId: fixture.command.vaultId,
  generationId: fixture.command.generationId,
  vaultRevision: 0,
  keyRevision: 1,
  masterEnvelope: fixture.command.masterEnvelope,
  recoveryEnvelope: fixture.command.recoveryEnvelope,
  objects: [],
  trash: [],
});
function memoryStorage(): SnapshotCacheStorage {
  const snapshots = new Map<string, { snapshot: unknown; savedAt: number }>();
  let lastEmail: string | null = null;
  return {
    async get(accountEmail) {
      return snapshots.get(accountEmail) ?? null;
    },
    async set(accountEmail, value, savedAt) {
      snapshots.set(accountEmail, { snapshot: value, savedAt });
      lastEmail = accountEmail;
    },
    async remove(accountEmail) {
      snapshots.delete(accountEmail);
      if (lastEmail === accountEmail) lastEmail = null;
    },
    async getLastEmail() {
      return lastEmail;
    },
  };
}

it("round-trips the ciphertext snapshot per normalized account", async () => {
  const cache = createSnapshotCache(memoryStorage());
  const saved = await cache.read(EMAIL);
  expect(saved).toBeNull();
  await cache.write(EMAIL, snapshot);
  const cached = await cache.read(EMAIL);
  expect(cached).toMatchObject({
    snapshot,
    savedAt: expect.any(Number),
  });
  expect(await cache.read("member@example.com")).toMatchObject({
    snapshot,
  });
  expect(await cache.readLastEmail()).toBe("member@example.com");
  await cache.clear(EMAIL);
  expect(await cache.read(EMAIL)).toBeNull();
  expect(await cache.readLastEmail()).toBeNull();
});

it("fails closed on malformed cached content instead of presenting it", async () => {
  const store = memoryStorage();
  await store.set("member@example.com", { broken: true }, 123);
  const cache = createSnapshotCache(store);
  expect(await cache.read("member@example.com")).toBeNull();
  await store.set("member@example.com", { ...snapshot, vaultId: 42 }, 123);
  expect(await cache.read("member@example.com")).toBeNull();
});

it("keeps working when no IndexedDB is available", async () => {
  const absent: SnapshotCacheStorage = {
    async get() {
      throw new Error("no storage");
    },
    async set() {
      throw new Error("no storage");
    },
    async remove() {
      throw new Error("no storage");
    },
    async getLastEmail() {
      throw new Error("no storage");
    },
  };
  const cache = createSnapshotCache(absent);
  expect(await cache.read(EMAIL)).toBeNull();
  expect(await cache.readLastEmail()).toBeNull();
  await expect(cache.write(EMAIL, snapshot)).resolves.toBeUndefined();
  await expect(cache.clear(EMAIL)).resolves.toBeUndefined();
});
