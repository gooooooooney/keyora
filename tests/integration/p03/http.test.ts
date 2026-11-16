import { env } from "cloudflare:test";
import { generateSignedCookie } from "hono/cookie";
import { beforeAll, expect, it } from "vitest";
import migration from "../../../migrations/0001_p03.sql?raw";
import { vaultSnapshotSchema } from "../../../src/contracts/vault";
import app from "../../../src/worker/p03";

const token = "fictional-p03-test-access-token-not-for-deploy";
const bindings = {
  KEYORA_DB: env.KEYORA_DB,
  P03_ACCESS_TOKEN: token,
  P03_SESSION_SECRET: "fictional-server-only-session-signing-key",
};
const base = "https://p03.test";
const headers = { Authorization: `Bearer ${token}`, Origin: base };

beforeAll(async () => {
  for (const sql of migration
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean))
    await env.KEYORA_DB.prepare(sql).run();
});

it("reports a real local D1 query and rejects missing access tokens", async () => {
  expect(
    (
      await app.request(
        `${base}/api/p03/session`,
        { method: "POST", headers },
        { ...bindings, P03_SESSION_SECRET: token },
      )
    ).status,
  ).toBe(503);
  const health = await app.request(`${base}/api/health`, {}, bindings);
  expect(await health.json()).toEqual({
    status: "ok",
    mode: "p03-test",
    database: "connected",
  });
  expect(
    (
      await app.request(
        `${base}/api/p03/session`,
        { method: "POST", headers: { Origin: base } },
        bindings,
      )
    ).status,
  ).toBe(401);
});

it("rejects writes from another origin and access without a signed session", async () => {
  expect(
    (
      await app.request(
        `${base}/api/p03/session`,
        {
          method: "POST",
          headers: { ...headers, Origin: "https://other.invalid" },
        },
        bindings,
      )
    ).status,
  ).toBe(403);
  expect(
    (await app.request(`${base}/api/p03/snapshot`, { headers }, bindings))
      .status,
  ).toBe(401);
});

it("keeps separate browser sessions isolated and rejects missing-object updates through HTTP", async () => {
  const first = await app.request(
    `${base}/api/p03/session`,
    { method: "POST", headers },
    bindings,
  );
  const cookie = first.headers.get("set-cookie")?.split(";")[0];
  expect(cookie).toBeTruthy();
  expect(first.headers.get("set-cookie")).toContain("HttpOnly");
  expect(first.headers.get("set-cookie")).toContain("Secure");
  const snapshot = vaultSnapshotSchema.parse(await first.json());
  const second = await app.request(
    `${base}/api/p03/session`,
    { method: "POST", headers },
    bindings,
  );
  expect(vaultSnapshotSchema.parse(await second.json()).vaultId).not.toBe(
    snapshot.vaultId,
  );
  const authenticated = { ...headers, Cookie: cookie ?? "" };
  const owner = await env.KEYORA_DB.prepare(
    "SELECT account_id FROM vaults WHERE vault_id = ?",
  )
    .bind(snapshot.vaultId)
    .first<{ account_id: string }>();
  const forged = await generateSignedCookie(
    "__Host-keyora-p03",
    owner?.account_id ?? "",
    token,
    { path: "/", secure: true },
  );
  expect(
    (
      await app.request(
        `${base}/api/p03/snapshot`,
        { headers: { ...headers, Cookie: forged.split(";")[0] ?? "" } },
        bindings,
      )
    ).status,
  ).toBe(401);
  const resumed = await app.request(
    `${base}/api/p03/session`,
    { method: "POST", headers: authenticated },
    bindings,
  );
  expect(await resumed.json()).toEqual(snapshot);
  const response = await app.request(
    `${base}/api/p03/mutations`,
    {
      method: "POST",
      headers: { ...authenticated, "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        expectedVaultRevision: 0,
        expectedKeyRevision: 1,
        expectedObjectRevision: 1,
        object: {
          version: 1,
          cipher: "AES-256-GCM",
          vaultId: snapshot.vaultId,
          generationId: snapshot.generationId,
          objectId: "fictional",
          kind: "record",
          revision: 2,
          nonce: "AAAAAAAAAAAAAAAA",
          ciphertext: "AAAAAAAAAAAAAAAAAAAAAA",
        },
      }),
    },
    bindings,
  );
  expect(response.status).toBe(409);
  const after = await app.request(
    `${base}/api/p03/snapshot`,
    { headers: authenticated },
    bindings,
  );
  expect(await after.json()).toEqual(snapshot);
});
