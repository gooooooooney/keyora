import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import https from "node:https";
import { Session } from "node:inspector";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { getPlatformProxy } from "wrangler";
import { z } from "zod";
import {
  accountSessionSchema,
  invitationResultSchema,
} from "../src/contracts/auth.ts";
import { p05Admin } from "../tests/e2e/sync/environment.ts";
import { prepareP05Environment } from "./p05-test-environment.mjs";

const execute = promisify(execFile);
const repository = process.cwd();
const output = resolve("docs/evidence/p05-completion/auth-baseline");
const sourcePaths = [
  "src",
  "migrations",
  "tests",
  "scripts",
  "package.json",
  "pnpm-lock.yaml",
  "vite.config.ts",
  "wrangler.p05.jsonc",
  "playwright.p05.config.ts",
];
const git = async (...args) =>
  (
    await execute("git", args, { cwd: repository, maxBuffer: 8 * 1024 * 1024 })
  ).stdout.trim();
const base = await git("rev-parse", `${process.argv[2] ?? "69ebecf"}^{commit}`);
const head = await git("rev-parse", "HEAD");
const cleanSource = () =>
  git("status", "--porcelain", "--untracked-files=all", "--", ...sourcePaths);
assert.equal(
  await cleanSource(),
  "",
  "Commit the source and this harness before running the reference baseline.",
);
await git("merge-base", "--is-ancestor", base, head);
await mkdir(output, { recursive: true });
const report = {
  base,
  head,
  startedAt: new Date().toISOString(),
  passed: false,
  sourceCleanAtStart: true,
  system: {
    node: process.version,
    cores: Number((await execute("nproc")).stdout.trim()),
    uptime: (await execute("uptime")).stdout.trim(),
  },
  lockfiles: {
    base: await git("rev-parse", `${base}:pnpm-lock.yaml`),
    head: await git("rev-parse", `${head}:pnpm-lock.yaml`),
  },
  claim:
    "Capture five alternating local HTTPS login and public-session reference samples for trunk and head. This does not establish a speedup or deployed Worker/browser performance.",
  method:
    "Both source versions run as bundled Node app adapters behind one localhost HTTPS listener and keep-alive agent, with the same isolated real workerd D1 database. Two equal-shaped fictional member accounts are invited through the real API and use its generated real passwords and cookies. Setup, one warmup per version, D1 session-count checks, API-absence probes and a separate inspector profile are outside latency samples. Production login limits remain active.",
  samples: [],
  failures: [],
  limits:
    "Node HTTPS transport and local workerd D1 only. Native crypto threads and the separate D1 process are outside the Node CPU profile. No deployed Worker, browser, physical-device or vault speedup claim. Different lockfiles, scheduling noise and account-specific salts can confound comparisons.",
};
let environment;
let proxy;
let server;
let agent;
let origin;

async function bundleVersions(root) {
  const tree = new Set(
    (await git("ls-tree", "-r", "--name-only", base, "--", "src")).split("\n"),
  );
  const virtualTree = {
    name: "committed-git-tree",
    setup(builder) {
      builder.onResolve({ filter: /^keyora-git-entry$/ }, () => ({
        path: "entry",
        namespace: "git-tree",
      }));
      builder.onLoad({ filter: /^entry$/, namespace: "git-tree" }, () => ({
        contents: "export {default as app} from './src/worker/index.ts';",
        loader: "js",
      }));
      builder.onResolve({ filter: /.*/, namespace: "git-tree" }, (args) => {
        if (!args.path.startsWith("."))
          return { path: args.path, external: true };
        const path = posix.normalize(
          posix.join(posix.dirname(args.importer), args.path),
        );
        const found = [
          path,
          `${path}.ts`,
          `${path}.tsx`,
          `${path}.js`,
          `${path}.json`,
          `${path}/index.ts`,
        ].find((candidate) => tree.has(candidate));
        if (!found)
          throw new Error(
            `No ${base} source for ${args.importer} -> ${args.path}`,
          );
        return { path: found, namespace: "git-tree" };
      });
      builder.onLoad({ filter: /.*/, namespace: "git-tree" }, async (args) => ({
        contents: (
          await execute("git", ["show", `${base}:${args.path}`], {
            cwd: repository,
            maxBuffer: 8 * 1024 * 1024,
          })
        ).stdout,
        loader: args.path.endsWith(".json")
          ? "json"
          : args.path.endsWith(".tsx")
            ? "tsx"
            : "ts",
      }));
    },
  };
  const options = {
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
  };
  await symlink(
    join(repository, "node_modules"),
    join(root, "node_modules"),
    "dir",
  );
  await build({
    ...options,
    entryPoints: ["keyora-git-entry"],
    plugins: [virtualTree],
    outfile: join(root, "base.mjs"),
  });
  await build({
    ...options,
    stdin: {
      contents: "export {default as app} from './src/worker/index.ts';",
      resolveDir: repository,
    },
    outfile: join(root, "head.mjs"),
  });
  return {
    base: (await import(pathToFileURL(join(root, "base.mjs")).href)).app,
    head: (await import(pathToFileURL(join(root, "head.mjs")).href)).app,
  };
}

function send(variant, path, { body, cookie = "" } = {}) {
  return new Promise((resolveResponse, reject) => {
    const started = performance.now();
    const request = https.request(
      `${origin}${path}`,
      {
        agent,
        method: body === undefined ? "GET" : "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie,
          "x-keyora-baseline-variant": variant,
          "cf-connecting-ip": "fictional-p05-baseline",
        },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolveResponse({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
            durationMs: performance.now() - started,
          }),
        );
      },
    );
    request.on("error", reject);
    request.setTimeout(30_000, () =>
      request.destroy(new Error("Local reference request timed out.")),
    );
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

function cookieFrom(response) {
  const cookies = response.headers["set-cookie"];
  assert.ok(cookies?.length, "Actual login must return a session cookie.");
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

async function sessionCount(email) {
  return z
    .object({ count: z.number().int().nonnegative() })
    .parse(
      await proxy.env.KEYORA_DB.prepare(
        "SELECT COUNT(*) AS count FROM auth_session s JOIN auth_user u ON u.id=s.userId WHERE u.email=?",
      )
        .bind(email)
        .first(),
    ).count;
}

async function login(variant, member, iteration) {
  const before = await sessionCount(member.email);
  const response = await send(variant, "/api/v1/auth/sign-in/email", {
    body: { email: member.email, password: member.initialPassword },
  });
  assert.equal(
    response.status,
    200,
    `${variant} login status, body ${response.body}`,
  );
  assert.deepEqual(JSON.parse(response.body), { success: true });
  const cookie = cookieFrom(response);
  const session = await send(variant, "/api/v1/auth/get-session", { cookie });
  assert.equal(session.status, 200);
  const publicSession = accountSessionSchema.parse(JSON.parse(session.body));
  assert.deepEqual(publicSession, {
    user: { email: member.email, role: "member" },
    vault: "locked",
  });
  const after = await sessionCount(member.email);
  assert.equal(
    after,
    before + 1,
    "A real successful login must add exactly one D1 session.",
  );
  return {
    cookie,
    sample: {
      iteration,
      variant,
      loginMs: response.durationMs,
      sessionMs: session.durationMs,
      loginStatus: response.status,
      sessionStatus: session.status,
      publicSession,
      sessionsBefore: before,
      sessionsAfter: after,
    },
  };
}

function summary(values) {
  assert.equal(values.length, 5);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    medianMs: sorted[2],
    minMs: sorted[0],
    maxMs: sorted[4],
  };
}

try {
  environment = await prepareP05Environment();
  const apps = await bundleVersions(environment.root);
  proxy = await getPlatformProxy({
    configPath: environment.env.KEYORA_P05_TEST_CONFIG,
    persist: { path: join(environment.env.KEYORA_P05_STATE, "v3") },
    remoteBindings: false,
  });
  server = https.createServer(
    {
      key: await readFile(join(environment.env.KEYORA_P05_TLS_DIR, "key.pem")),
      cert: await readFile(
        join(environment.env.KEYORA_P05_TLS_DIR, "cert.pem"),
      ),
    },
    async (incoming, outgoing) => {
      try {
        const variant = incoming.headers["x-keyora-baseline-variant"];
        assert.ok(variant === "base" || variant === "head");
        const headers = new Headers();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2)
          headers.append(
            incoming.rawHeaders[index],
            incoming.rawHeaders[index + 1],
          );
        headers.delete("x-keyora-baseline-variant");
        const chunks = [];
        for await (const chunk of incoming) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        const response = await apps[variant].fetch(
          new Request(`${origin}${incoming.url}`, {
            method: incoming.method,
            headers,
            body: body.length ? body : undefined,
          }),
          {
            KEYORA_DB: proxy.env.KEYORA_DB,
            AUTH_ORIGIN: origin,
            AUTH_SECRET:
              "fictional-p05-reference-signing-secret-not-for-deployment",
          },
        );
        const responseHeaders = Object.fromEntries(response.headers);
        const cookies = response.headers.getSetCookie();
        if (cookies.length) responseHeaders["set-cookie"] = cookies;
        outgoing.writeHead(response.status, responseHeaders);
        outgoing.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        report.failures.push(
          error instanceof Error ? error.message : String(error),
        );
        outgoing.writeHead(500).end();
      }
    },
  );
  await new Promise((resolveListening, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListening);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  origin = `https://127.0.0.1:${address.port}`;
  agent = new https.Agent({
    keepAlive: true,
    maxSockets: 1,
    rejectUnauthorized: false,
  });
  const administration = await send("head", "/api/v1/auth/sign-in/email", {
    body: p05Admin,
  });
  assert.equal(administration.status, 200);
  const administratorCookie = cookieFrom(administration);
  const members = {};
  const warmups = {};
  for (const variant of ["base", "head"]) {
    const invited = await send("head", "/api/v1/auth/admin/invite", {
      cookie: administratorCookie,
      body: { email: `fictional-reference-${variant}@example.com` },
    });
    assert.equal(invited.status, 201);
    members[variant] = invitationResultSchema.parse(JSON.parse(invited.body));
    warmups[variant] = await login(variant, members[variant], "warmup");
    const anonymous = await send(variant, "/api/v1/auth/get-session");
    assert.equal(anonymous.status, 200);
    assert.equal(JSON.parse(anonymous.body), null);
  }
  const baseVault = await send("base", "/api/v1/vault", {
    cookie: warmups.base.cookie,
  });
  const baseAnonymousVault = await send("base", "/api/v1/vault");
  const headVault = await send("head", "/api/v1/vault", {
    cookie: warmups.head.cookie,
  });
  const headAnonymousVault = await send("head", "/api/v1/vault");
  assert.equal(baseVault.status, 404);
  assert.equal(baseAnonymousVault.status, 404);
  assert.equal(headVault.status, 200);
  assert.equal(JSON.parse(headVault.body), null);
  assert.equal(headAnonymousVault.status, 401);
  report.apiBoundary = {
    baseAuthenticated: baseVault.status,
    baseAnonymous: baseAnonymousVault.status,
    headAuthenticated: headVault.status,
    headAnonymous: headAnonymousVault.status,
    headAuthenticatedBody: null,
  };
  report.beforeSamples = {
    uptime: (await execute("uptime")).stdout.trim(),
    warmups: Object.values(warmups).map((value) => value.sample),
  };
  for (let iteration = 0; iteration < 5; iteration++)
    for (const variant of ["base", "head"])
      report.samples.push(
        (await login(variant, members[variant], iteration)).sample,
      );
  report.summary = Object.fromEntries(
    ["base", "head"].map((variant) => {
      const samples = report.samples.filter(
        (sample) => sample.variant === variant,
      );
      return [
        variant,
        {
          login: summary(samples.map((sample) => sample.loginMs)),
          publicSession: summary(samples.map((sample) => sample.sessionMs)),
        },
      ];
    }),
  );
  const inspector = new Session();
  inspector.connect();
  const post = (method, params = {}) =>
    new Promise((resolveResult, reject) =>
      inspector.post(method, params, (error, result) =>
        error ? reject(error) : resolveResult(result),
      ),
    );
  try {
    await post("Profiler.enable");
    await post("Profiler.start");
    for (const variant of ["base", "head"])
      await login(variant, members[variant], "profile-excluded");
    const { profile } = await post("Profiler.stop");
    await writeFile(
      join(output, "auth-reference.cpuprofile"),
      JSON.stringify(profile),
    );
    const hits = new Map();
    for (const sample of profile.samples ?? [])
      hits.set(sample, (hits.get(sample) ?? 0) + 1);
    report.profile = {
      excludedFromSamples: true,
      artifact:
        "docs/evidence/p05-completion/auth-baseline/auth-reference.cpuprofile",
      topFrames: profile.nodes
        .map((node) => ({
          function: node.callFrame.functionName,
          url: node.callFrame.url,
          line: node.callFrame.lineNumber + 1,
          samples: hits.get(node.id) ?? 0,
        }))
        .sort((a, b) => b.samples - a.samples)
        .slice(0, 12),
      attribution:
        "Inconclusive. Main-process samples do not attribute native password crypto threads or the separate workerd D1 process, so they cannot establish the causal latency limiter.",
    };
  } finally {
    inspector.disconnect();
  }
  assert.equal(report.failures.length, 0);
  assert.equal(await git("rev-parse", "HEAD"), head);
  assert.equal(await cleanSource(), "");
  report.sourceCleanAtEnd = true;
  report.passed = true;
  report.verdict =
    "Reference behavior and work checks passed. No comparative speedup claim; attribution remains inconclusive.";
} catch (error) {
  report.failures.push(error instanceof Error ? error.message : String(error));
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(
    join(output, "samples.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  agent?.destroy();
  if (server)
    await new Promise((closed, reject) =>
      server.close((error) => (error ? reject(error) : closed())),
    );
  await proxy?.dispose();
  await environment?.dispose();
}
console.log(
  JSON.stringify(
    {
      passed: report.passed,
      base,
      head,
      summary: report.summary,
      apiBoundary: report.apiBoundary,
      failures: report.failures,
      attribution: report.profile.attribution,
      artifact: join(output, "samples.json"),
    },
    null,
    2,
  ),
);
