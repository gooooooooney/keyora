import { afterEach, expect, it, vi } from "vitest";
import {
  createVaultTransport,
  VaultHttpError,
  type VaultTransport,
} from "../../../src/adapters/http/vault/client";
import {
  type AccountVault,
  accountVaultSchema,
  type ObjectBatch,
} from "../../../src/contracts/vault";
import type { VaultTask } from "../../../src/contracts/vault-worker";
import { randomBytes } from "../../../src/core/crypto/aead";
import { encodeBase64Url, encodeUtf8 } from "../../../src/core/crypto/encoding";
import {
  generationIdSchema,
  objectIdSchema,
} from "../../../src/core/crypto/protocol";
import * as cryptoVault from "../../../src/core/crypto/vault";
import { createVaultRuntime } from "../../../src/web/session/vault-runtime";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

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
const bytes = () =>
  Uint8Array.from(fixture.vaultKeyHex.match(/../g) ?? [], (part) =>
    Number.parseInt(part, 16),
  );
const save: VaultTask = {
  kind: "apply",
  intent: {
    kind: "save-record",
    id: objectIdSchema.parse("record-unit"),
    baseRevision: null,
    baseGenerationId: header.generationId,
    baseKeyRevision: 1,
    draft: {
      name: "虚构账号",
      username: "unit@example.com",
      password: "fictional-unit-record-secret",
      website: "https://example.com",
      notes: "",
      folderId: null,
      favorite: false,
    },
  },
};
function boundary() {
  let current: AccountVault | null = header;
  const transport: VaultTransport = {
    restore: createVaultTransport().restore,
    rotateKeys: createVaultTransport().rotateKeys,
    deleteAccount: createVaultTransport().deleteAccount,
    snapshot: async () => current,
    create: async (command) => ({
      kind: "vault-created",
      requestId: command.requestId,
      vaultId: command.vaultId,
      generationId: command.generationId,
      vaultRevision: 0,
      keyRevision: 1,
    }),
    batch: async (command) => ({
      kind: "batch-committed",
      requestId: command.requestId,
      generationId: command.generationId,
      vaultRevision: command.expectedVaultRevision + 1,
      changedCount: command.changes.length,
    }),
    receipt: async () => null,
  };
  return {
    transport,
    set(value: AccountVault | null) {
      current = value;
    },
  };
}
function readBack(command: ObjectBatch) {
  return accountVaultSchema.parse({
    ...header,
    vaultRevision: command.expectedVaultRevision + 1,
    objects: command.changes.flatMap((change) =>
      change.kind === "put" ? [change.object] : [],
    ),
  });
}
const run = (runtime: ReturnType<typeof createVaultRuntime>, task: VaultTask) =>
  runtime.execute(crypto.randomUUID(), task);
afterEach(() => vi.restoreAllMocks());

it("never presents failed or malformed inspection as an uninitialized vault", async () => {
  const server = boundary();
  server.transport.snapshot = async () => {
    throw new Error("malformed storage response");
  };
  const runtime = createVaultRuntime(server.transport);
  const reply = await run(runtime, {
    kind: "inspect",
    accountEmail: "member@example.com",
  });
  expect(reply).toMatchObject({
    kind: "error",
    code: "integrity",
    view: { kind: "locked" },
  });
  runtime.dispose();
});

it("retains the exact ciphertext and request ID through missing receipts and uncertain retries", async () => {
  const server = boundary();
  const posted: ObjectBatch[] = [];
  server.transport.batch = async (command) => {
    posted.push(structuredClone(command));
    server.set(readBack(command));
    if (posted.length === 1)
      throw new VaultHttpError("unknown", "lost response");
    return {
      kind: "batch-committed",
      requestId: command.requestId,
      generationId: command.generationId,
      vaultRevision: command.expectedVaultRevision + 1,
      changedCount: command.changes.length,
    };
  };
  const runtime = createVaultRuntime(server.transport);
  expect(
    await run(runtime, {
      kind: "unlock",
      accountEmail: "member@example.com",
      masterPassword: fixture.masterPassword,
    }),
  ).toMatchObject({ kind: "result", view: { kind: "open", write: "idle" } });
  expect(await run(runtime, save)).toMatchObject({
    kind: "error",
    code: "unknown",
    view: { kind: "open", write: "unknown" },
  });
  expect(await run(runtime, save)).toMatchObject({
    kind: "error",
    code: "unknown",
  });
  expect(posted).toHaveLength(1);
  expect(await run(runtime, { kind: "reconcile", retry: false })).toMatchObject(
    { kind: "error", code: "unknown", view: { write: "unknown" } },
  );
  expect(await run(runtime, { kind: "reconcile", retry: true })).toMatchObject({
    kind: "result",
    view: {
      kind: "open",
      write: "idle",
      data: {
        records: [{ password: "fictional-unit-record-secret", revision: 1 }],
      },
    },
  });
  expect(posted).toHaveLength(2);
  expect(posted[1]).toEqual(posted[0]);
  runtime.dispose();
});

it("clears definitively rejected pending writes so an edited draft can be submitted", async () => {
  const server = boundary();
  const posted: ObjectBatch[] = [];
  server.transport.batch = async (command) => {
    posted.push(command);
    throw new VaultHttpError("invalid", "rejected");
  };
  const runtime = createVaultRuntime(server.transport);
  await run(runtime, {
    kind: "unlock",
    accountEmail: "member@example.com",
    masterPassword: fixture.masterPassword,
  });
  expect(await run(runtime, save)).toMatchObject({
    kind: "error",
    code: "invalid",
    view: { kind: "open", write: "idle" },
  });
  await run(runtime, save);
  expect(posted).toHaveLength(2);
  expect(posted[1]?.requestId).not.toBe(posted[0]?.requestId);
  runtime.dispose();
});

it("requires a new unlock after a generation changes even with the same key version", async () => {
  const server = boundary();
  const runtime = createVaultRuntime(server.transport);
  await run(runtime, {
    kind: "unlock",
    accountEmail: "member@example.com",
    masterPassword: fixture.masterPassword,
  });
  server.set({
    ...header,
    generationId: generationIdSchema.parse(crypto.randomUUID()),
    vaultRevision: 1,
  });
  expect(
    await run(runtime, {
      kind: "refresh",
      cleanup: false,
      accountEmail: "member@example.com",
    }),
  ).toMatchObject({ kind: "error", code: "locked", view: { kind: "locked" } });
  expect(await run(runtime, save)).toMatchObject({
    kind: "error",
    code: "locked",
    view: { kind: "locked" },
  });
  runtime.dispose();
});

it("does not expose partially decrypted records if their authenticated business identity is invalid", async () => {
  const server = boundary();
  const object = await cryptoVault.encryptObject({
    vaultKey: bytes(),
    vaultId: header.vaultId,
    generationId: header.generationId,
    objectId: objectIdSchema.parse("bad-record"),
    kind: "record",
    revision: 1,
    plaintext: encodeUtf8(
      JSON.stringify({
        id: "bad-record",
        revision: 2,
        name: "corrupt-name-marker",
        password: "corrupt-password-marker",
        username: "",
        website: "",
        notes: "",
        favorite: false,
        folderId: null,
        deletedAt: null,
      }),
    ),
  });
  server.set({ ...header, objects: [object] });
  const runtime = createVaultRuntime(server.transport);
  const reply = await run(runtime, {
    kind: "unlock",
    accountEmail: "member@example.com",
    masterPassword: fixture.masterPassword,
  });
  expect(reply).toMatchObject({
    kind: "error",
    code: "invalid",
    view: { kind: "locked" },
  });
  expect(JSON.stringify(reply)).not.toContain("corrupt-password-marker");
  expect(JSON.stringify(reply)).not.toContain("corrupt-name-marker");
  runtime.dispose();
});

it("zeros key bytes returned by a late KDF boundary after disposal", async () => {
  const server = boundary();
  const returned = bytes();
  let resolve: (value: Uint8Array) => void = () => {};
  const pending = new Promise<Uint8Array>((done) => {
    resolve = done;
  });
  const unwrap = vi
    .spyOn(cryptoVault, "unwrapVaultKey")
    .mockReturnValue(pending);
  const runtime = createVaultRuntime(server.transport);
  const result = run(runtime, {
    kind: "unlock",
    accountEmail: "member@example.com",
    masterPassword: fixture.masterPassword,
  });
  await vi.waitFor(() => expect(unwrap).toHaveBeenCalledTimes(1));
  runtime.dispose();
  resolve(returned);
  expect(await result).toMatchObject({
    kind: "error",
    view: { kind: "locked" },
  });
  expect([...returned]).toEqual(Array(32).fill(0));
});

it("clears an open view when authentication is revoked", async () => {
  const server = boundary();
  const runtime = createVaultRuntime(server.transport);
  await run(runtime, {
    kind: "unlock",
    accountEmail: "member@example.com",
    masterPassword: fixture.masterPassword,
  });
  server.transport.snapshot = async () => {
    throw new VaultHttpError("expired", "revoked");
  };
  expect(
    await run(runtime, {
      kind: "refresh",
      cleanup: false,
      accountEmail: "member@example.com",
    }),
  ).toMatchObject({ kind: "error", code: "expired", view: { kind: "locked" } });
  runtime.dispose();
});

it("wraps and unlocks via biometric envelope without exposing raw vault keys and rejects stale revisions", async () => {
  const server = boundary();
  const runtime = createVaultRuntime(server.transport);
  const wrappingSecret = encodeBase64Url(randomBytes(32));
  const credentialId = encodeBase64Url(randomBytes(24));

  expect(
    await run(runtime, {
      kind: "wrap-biometric-key",
      mode: "webauthn-prf",
      accountEmail: "mac@example.com",
      credentialId,
      wrappingSecret,
    }),
  ).toMatchObject({ kind: "error", code: "locked" });

  await run(runtime, {
    kind: "unlock",
    accountEmail: "member@example.com",
    masterPassword: fixture.masterPassword,
  });
  const saved = await run(runtime, save);
  expect(saved.kind).toBe("result");
  const current = await server.transport.snapshot();
  if (current) {
    server.set(
      readBack({
        requestId: crypto.randomUUID(),
        vaultId: header.vaultId,
        generationId: header.generationId,
        expectedVaultRevision: 0,
        expectedKeyRevision: 1,
        changes: [
          {
            kind: "put",
            expectedObjectRevision: null,
            deletedAt: null,
            object: await cryptoVault.encryptObject({
              vaultKey: bytes(),
              vaultId: header.vaultId,
              generationId: header.generationId,
              objectId: objectIdSchema.parse("record-bio"),
              kind: "record",
              revision: 1,
              plaintext: encodeUtf8(
                JSON.stringify({
                  id: "record-bio",
                  revision: 1,
                  name: "指纹解锁账号",
                  username: "bio@example.com",
                  password: "fictional-bio-password",
                  website: "https://example.com",
                  notes: "",
                  folderId: null,
                  favorite: false,
                  deletedAt: null,
                }),
              ),
            }),
          },
        ],
      }),
    );
  }

  const wrapped = await run(runtime, {
    kind: "wrap-biometric-key",
    mode: "webauthn-prf",
    accountEmail: "mac@example.com",
    credentialId,
    wrappingSecret,
  });
  expect(wrapped.kind).toBe("biometric-key-wrapped");
  if (wrapped.kind !== "biometric-key-wrapped") return;
  expect(JSON.stringify(wrapped.envelope)).not.toContain(
    encodeBase64Url(bytes()),
  );
  runtime.dispose();

  const freshRuntime = createVaultRuntime(server.transport);
  const wrongUnlock = await run(freshRuntime, {
    kind: "unlock-biometric",
    accountEmail: "member@example.com",
    envelope: wrapped.envelope,
    wrappingSecret: encodeBase64Url(randomBytes(32)),
  });
  expect(wrongUnlock).toMatchObject({
    kind: "error",
    code: "invalid",
    view: { kind: "locked" },
  });

  const unlocked = await run(freshRuntime, {
    kind: "unlock-biometric",
    accountEmail: "member@example.com",
    envelope: wrapped.envelope,
    wrappingSecret,
  });
  expect(unlocked).toMatchObject({
    kind: "result",
    view: {
      kind: "open",
      vaultId: header.vaultId,
      data: {
        records: [{ id: "record-bio", name: "指纹解锁账号" }],
      },
    },
  });

  // Rotating master key increments keyRevision -> stale biometric envelope must be rejected
  const staleRuntime = createVaultRuntime(server.transport);
  server.set({ ...header, keyRevision: 2 });
  const staleReply = await run(staleRuntime, {
    kind: "unlock-biometric",
    accountEmail: "member@example.com",
    envelope: wrapped.envelope,
    wrappingSecret,
  });
  expect(staleReply).toMatchObject({
    kind: "error",
    code: "invalid",
    message: "密码库密钥或版本已更新，请使用主密码重新解锁。",
    view: { kind: "locked" },
  });

  freshRuntime.dispose();
  staleRuntime.dispose();
});
