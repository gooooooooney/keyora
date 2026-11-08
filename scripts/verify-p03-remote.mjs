import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const configuration = JSON.parse(readFileSync("wrangler.p03.jsonc", "utf8"));
assert.equal(configuration.name, "keyora-p03-test");
assert.equal(configuration.d1_databases[0].database_name, "keyora-p03-test");
const origin = `https://${configuration.routes[0].pattern}`;
assert.equal(origin, "https://kryora.gooney.app");
const token = readFileSync(
  join(homedir(), ".config/keyora/p03-access-token"),
  "utf8",
).trim();
const output = "docs/evidence/p03-final/remote-api.json";
const report = { origin, capturedAt: new Date().toISOString(), checks: [] };
const key = await crypto.subtle.importKey(
  "raw",
  crypto.getRandomValues(new Uint8Array(32)),
  "AES-GCM",
  false,
  ["encrypt", "decrypt"],
);

function client() {
  let cookie = "";
  return async (path, body, expected = 200) => {
    const response = await fetch(`${origin}/api/p03/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const updated = response.headers.get("set-cookie");
    if (updated) cookie = updated.split(";")[0];
    const value = await response.json();
    assert.equal(
      response.status,
      expected,
      `${path}: unexpected HTTP status ${response.status}`,
    );
    return value;
  };
}

async function object(
  vaultId,
  generationId,
  objectId = crypto.randomUUID(),
  revision = 1,
) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(
    `fictional-${objectId}-${revision}`,
  );
  const additionalData = new TextEncoder().encode(
    JSON.stringify([
      "keyora-object",
      1,
      vaultId,
      generationId,
      objectId,
      "record",
      revision,
    ]),
  );
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData, tagLength: 128 },
    key,
    plaintext,
  );
  return {
    version: 1,
    cipher: "AES-256-GCM",
    vaultId,
    generationId,
    objectId,
    kind: "record",
    revision,
    nonce: Buffer.from(nonce).toString("base64url"),
    ciphertext: Buffer.from(ciphertext).toString("base64url"),
  };
}

async function check(name, operation) {
  try {
    await operation();
    report.checks.push({ name, status: "passed" });
    console.log(`PASS ${name}`);
  } catch (error) {
    report.checks.push({ name, status: "failed", detail: error.message });
    throw error;
  }
}

try {
  const a = client();
  const b = client();
  const initial = await a("session", {});
  const other = await b("session", {});
  const fixture = await object(initial.vaultId, initial.generationId);
  let current;
  await check(
    "missing-object update rolls back vault revision and request receipt",
    async () => {
      const requestId = crypto.randomUUID();
      await a(
        "mutations",
        {
          requestId,
          expectedVaultRevision: 0,
          expectedKeyRevision: 1,
          expectedObjectRevision: 1,
          object: await object(
            initial.vaultId,
            initial.generationId,
            fixture.objectId,
            2,
          ),
        },
        409,
      );
      assert.deepEqual(await a("snapshot"), initial);
      await a("mutations", {
        requestId,
        expectedVaultRevision: 0,
        expectedKeyRevision: 1,
        expectedObjectRevision: null,
        object: fixture,
      });
      current = await a("snapshot");
      assert.equal(current.vaultRevision, 1);
    },
  );
  await check(
    "cross-account object writes are rejected without changing either vault",
    async () => {
      await b(
        "mutations",
        {
          requestId: crypto.randomUUID(),
          expectedVaultRevision: 1,
          expectedKeyRevision: 1,
          expectedObjectRevision: 1,
          object: await object(
            initial.vaultId,
            initial.generationId,
            fixture.objectId,
            2,
          ),
        },
        409,
      );
      assert.deepEqual(await b("snapshot"), other);
      assert.deepEqual(await a("snapshot"), current);
    },
  );
  await check(
    "same-request retry returns its receipt and changed digest is rejected",
    async () => {
      const command = {
        requestId: crypto.randomUUID(),
        expectedVaultRevision: current.vaultRevision,
        expectedKeyRevision: 1,
        expectedObjectRevision: 1,
        object: await object(
          initial.vaultId,
          initial.generationId,
          fixture.objectId,
          2,
        ),
      };
      const first = await a("mutations", command);
      assert.deepEqual(await a("mutations", command), first);
      await a(
        "mutations",
        {
          ...command,
          object: await object(
            initial.vaultId,
            initial.generationId,
            fixture.objectId,
            2,
          ),
        },
        409,
      );
      current = await a("snapshot");
      assert.equal(current.vaultRevision, 2);
    },
  );
  await check(
    "incomplete staging leaves the current snapshot readable",
    async () => {
      const restore = await a("restores", {});
      const item = await object(initial.vaultId, restore.generationId);
      await a(`restores/${restore.generationId}/chunks`, {
        chunkId: "partial",
        expectedStagingRevision: 0,
        objects: [item],
      });
      assert.deepEqual(await a("snapshot"), current);
    },
  );
  await check(
    "an edit after freeze prevents restoring the stale generation",
    async () => {
      const restore = await a("restores", {});
      const path = `restores/${restore.generationId}`;
      await a(`${path}/chunks`, {
        chunkId: "frozen",
        expectedStagingRevision: 0,
        objects: [await object(initial.vaultId, restore.generationId)],
      });
      await a(`${path}/freeze`, {});
      await a("mutations", {
        requestId: crypto.randomUUID(),
        expectedVaultRevision: current.vaultRevision,
        expectedKeyRevision: 1,
        expectedObjectRevision: 2,
        object: await object(
          initial.vaultId,
          initial.generationId,
          fixture.objectId,
          3,
        ),
      });
      current = await a("snapshot");
      await a(
        `${path}/commit`,
        {
          requestId: crypto.randomUUID(),
          expectedVaultRevision: restore.expectedVaultRevision,
          expectedKeyRevision: restore.expectedKeyRevision,
        },
        409,
      );
      assert.deepEqual(await a("snapshot"), current);
    },
  );
  await check(
    "a late INSERT failure rolls back every group, staging revision and chunk receipt",
    async () => {
      const restore = await a("restores", {});
      const path = `restores/${restore.generationId}`;
      const seed = await object(
        initial.vaultId,
        restore.generationId,
        "existing",
      );
      await a(`${path}/chunks`, {
        chunkId: "seed",
        expectedStagingRevision: 0,
        objects: [seed],
      });
      const items = await Promise.all(
        Array.from({ length: 100 }, (_, index) =>
          object(
            initial.vaultId,
            restore.generationId,
            index === 99 ? "existing" : `item-${index}`,
          ),
        ),
      );
      await a(
        `${path}/chunks`,
        {
          chunkId: "retry-after-failure",
          expectedStagingRevision: 1,
          objects: items,
        },
        500,
      );
      assert.deepEqual(await a("snapshot"), current);
      items[99] = await object(
        initial.vaultId,
        restore.generationId,
        "item-99",
      );
      const retried = await a(`${path}/chunks`, {
        chunkId: "retry-after-failure",
        expectedStagingRevision: 1,
        objects: items,
      });
      assert.equal(retried.stagingRevision, 2);
      const frozen = await a(`${path}/freeze`, {});
      assert.equal(frozen.objectCount, 101);
      const commit = {
        requestId: crypto.randomUUID(),
        expectedVaultRevision: restore.expectedVaultRevision,
        expectedKeyRevision: restore.expectedKeyRevision,
      };
      const first = await a(`${path}/commit`, commit);
      assert.deepEqual(await a(`${path}/commit`, commit), first);
      current = await a("snapshot");
      assert.equal(current.generationId, restore.generationId);
      assert.equal(current.objects.length, 101);
    },
  );
  await check(
    "a write to a retired generation fails even with the latest vault revision",
    async () => {
      await a(
        "mutations",
        {
          requestId: crypto.randomUUID(),
          expectedVaultRevision: current.vaultRevision,
          expectedKeyRevision: current.keyRevision,
          expectedObjectRevision: 3,
          object: await object(
            initial.vaultId,
            initial.generationId,
            fixture.objectId,
            4,
          ),
        },
        409,
      );
      assert.deepEqual(await a("snapshot"), current);
    },
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  report.verdict = process.exitCode === 1 ? "NOT VERIFIED" : "VERIFIED";
  mkdirSync("docs/evidence/p03-final", { recursive: true });
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
}
