import { expect, it } from "vitest";
import { createVaultTransport } from "../../../src/adapters/http/vault/client";
import { accountVaultSchema } from "../../../src/contracts/vault";
import { encodeUtf8 } from "../../../src/core/crypto/encoding";
import {
  generationIdSchema,
  objectIdSchema,
  vaultIdSchema,
} from "../../../src/core/crypto/protocol";
import { decryptObject, encryptObject } from "../../../src/core/crypto/vault";
import { createVaultRuntime } from "../../../src/web/session/vault-runtime";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};

const key = Uint8Array.from(fixture.vaultKeyHex.match(/../g) ?? [], (part) =>
  Number.parseInt(part, 16),
);
const record = {
  id: "identity-record",
  revision: 1,
  name: "Fictional identity marker",
  username: "",
  password: "fictional-identity-secret",
  website: "",
  notes: "",
  folderId: null,
  favorite: false,
  deletedAt: null,
};
const folder = { id: "identity-folder", name: "Fictional folder" };
async function candidate(
  kind: "record" | "folder",
  mismatch?: "vaultId" | "generationId",
) {
  const value = kind === "record" ? record : folder;
  const object = await encryptObject({
    vaultKey: key,
    vaultId: vaultIdSchema.parse(
      mismatch === "vaultId"
        ? "00000000-0000-4000-8000-000000000001"
        : fixture.command.vaultId,
    ),
    generationId: generationIdSchema.parse(
      mismatch === "generationId"
        ? "00000000-0000-4000-8000-000000000001"
        : fixture.command.generationId,
    ),
    objectId: objectIdSchema.parse(value.id),
    kind,
    revision: 1,
    plaintext: encodeUtf8(JSON.stringify(value)),
  });
  expect(await decryptObject(key, object)).toEqual(
    encodeUtf8(JSON.stringify(value)),
  );
  return {
    vaultId: fixture.command.vaultId,
    generationId: fixture.command.generationId,
    vaultRevision: 1,
    keyRevision: 1,
    masterEnvelope: fixture.command.masterEnvelope,
    recoveryEnvelope: fixture.command.recoveryEnvelope,
    objects: [object],
    trash: [],
  };
}

it.each([
  ["record", "vaultId"],
  ["record", "generationId"],
  ["folder", "vaultId"],
  ["folder", "generationId"],
] as const)(
  "rejects authenticated %s ciphertext from another %s before exposing plaintext",
  async (kind, field) => {
    const raw = await candidate(kind, field);
    const transport = createVaultTransport(async () => Response.json(raw));
    const runtime = createVaultRuntime(transport);
    try {
      const reply = await runtime.execute(crypto.randomUUID(), {
        kind: "unlock",
        accountEmail: "member@example.com",
        masterPassword: fixture.masterPassword,
      });
      expect(reply).toMatchObject({
        kind: "error",
        code: "integrity",
        view: { kind: "locked" },
      });
      expect(JSON.stringify(reply)).not.toContain(
        kind === "record" ? record.password : folder.name,
      );
      expect(accountVaultSchema.safeParse(raw).success).toBe(false);
    } finally {
      runtime.dispose();
    }
  },
);

it("opens authenticated ciphertext whose identity matches the snapshot", async () => {
  const raw = await candidate("record");
  const transport = createVaultTransport(async () => Response.json(raw));
  const runtime = createVaultRuntime(transport);
  try {
    expect(
      await runtime.execute(crypto.randomUUID(), {
        kind: "unlock",
        accountEmail: "member@example.com",
        masterPassword: fixture.masterPassword,
      }),
    ).toMatchObject({
      kind: "result",
      view: { kind: "open", data: { records: [record] } },
    });
  } finally {
    runtime.dispose();
  }
});
