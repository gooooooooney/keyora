import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createSecureServer } from "node:http2";
import { createRequire } from "node:module";
const require = createRequire(join(process.cwd(), "package.json"));
const { request } = require("@playwright/test");
const root = await mkdtemp(join(tmpdir(), "keyora-transport-probe-"));
const output = fileURLToPath(
  new URL("./transport-probe.json", import.meta.url),
);
try {
  await promisify(execFile)("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    join(root, "probe-key.pem"),
    "-out",
    join(root, "probe-cert.pem"),
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
  ]);
  const events = [];
  const state = new WeakMap();
  let current;
  let nextId = 0;
  const server = createSecureServer(
    {
      key: await readFile(root + "/probe-key.pem"),
      cert: await readFile(root + "/probe-cert.pem"),
      allowHTTP1: true,
    },
    (req, res) => {
      const connection = state.get(req.socket);
      connection.requests++;
      events.push({
        kind: "request",
        case: current.name,
        socket: connection.id,
        path: req.url,
        connectionHeader: req.headers.connection,
        cookiePresent: Boolean(req.headers.cookie),
      });
      if (req.url === "/login") {
        res
          .writeHead(200, {
            "Content-Type": "application/json",
            "Set-Cookie": "fixture_admin=fictional; Secure; HttpOnly; Path=/",
          })
          .end('{"success":true}');
        return;
      }
      assert.equal(req.url, "/invite");
      assert.ok(req.headers.cookie?.includes("fixture_admin="));
      current.writes++;
      if (connection.requests > 1) {
        events.push({
          kind: "simulated-close-after-write",
          case: current.name,
          socket: connection.id,
          writes: current.writes,
        });
        req.socket.destroy();
        return;
      }
      res
        .writeHead(201, { "Content-Type": "application/json" })
        .end('{"created":true}');
    },
  );
  server.on("secureConnection", (socket) => {
    const connection = { id: ++nextId, requests: 0 };
    state.set(socket, connection);
    events.push({
      kind: "secure-connection",
      case: current.name,
      socket: connection.id,
    });
    socket.on("close", () =>
      events.push({ kind: "socket-close", socket: connection.id }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `https://127.0.0.1:${server.address().port}`;
  const results = [];
  try {
    for (const [name, close, maxRetries] of [
      ["pooled-default", false, 0],
      ["connection-close", true, 0],
      ["pooled-retry", false, 1],
    ]) {
      current = { name, writes: 0 };
      const context = await request.newContext({
        baseURL: origin,
        ignoreHTTPSErrors: true,
        ...(close ? { extraHTTPHeaders: { Connection: "close" } } : {}),
      });
      try {
        assert.equal(
          (
            await context.post("/login", { data: { fictional: true } })
          ).status(),
          200,
        );
        let status;
        let error;
        try {
          status = (
            await context.post("/invite", {
              data: { email: "fixture@example.com" },
              maxRetries,
            })
          ).status();
        } catch (e) {
          error = e.message.split("\n")[0];
        }
        results.push({
          case: name,
          status: status ?? null,
          error: error ?? null,
          writes: current.writes,
        });
      } finally {
        await context.dispose();
      }
    }
    assert.equal(results[0].status, null);
    assert.match(results[0].error, /socket hang up|ECONNRESET/);
    assert.equal(results[0].writes, 1);
    assert.equal(results[1].status, 201);
    assert.equal(results[1].writes, 1);
    assert.equal(results[2].status, 201);
    assert.equal(results[2].writes, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const report = {
    node: process.version,
    playwright: require("@playwright/test/package.json").version,
    method:
      "Synthetic peer closes the second request on each actual TLS socket after recording its side effect. This intentionally demonstrates a reuse-sensitive connection reset and retry hazard; it does not reproduce the original CI idle-timeout cause.",
    results,
    events,
  };
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(root, { recursive: true, force: true });
}
