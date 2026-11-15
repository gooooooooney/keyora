# P05 CI administrative HTTPS transport

## Overview

CI run43668643183 at head1293528193ef64644a2b3cc922b05627f5947518 failed before the WebKit navigation test body. Its member fixture's real POST to `/api/v1/auth/admin/invite` received `ECONNRESET`;19 other functional cases and every preceding CI step passed. This is separate from the earlier idle-clock unlock timeout. The original CI socket lifecycle was not recorded, so its exact cause remains unproven.

A fixture-only `Connection: close` header removes reuse of the administration context's idle TCP connection without replaying a potentially committed invitation. A real HTTPS/Playwright simulation demonstrates this failure class and the duplicate-side-effect risk of enabling retries. It does not reproduce the historical CI timing or prove that idle expiry caused that event.

## How it works

The module-level administration APIRequestContext is created once per test worker. It logs in once, retains its cookie jar, and sends one invitation before each test. Browser activity proceeds while that administration transport is idle. The context is disposed in afterAll. See [fixture](/root/.t3/projects/keyora/tests/e2e/sync/helpers.ts:32).

Playwright1.64.1 gives each APIRequestContext its own Node HTTPS agent with keepAlive enabled. Later requests may reuse its free socket. Disposing the context destroys its agents. Extra HTTP headers reach the Node request; maxRetries defaults to0, and explicitly enabled retries replay the request after ECONNRESET. See [agent](/root/.t3/projects/keyora/node_modules/.pnpm/playwright-core@1.64.1/node_modules/playwright-core/lib/coreBundle.js:27702), [disposal](/root/.t3/projects/keyora/node_modules/.pnpm/playwright-core@1.64.1/node_modules/playwright-core/lib/coreBundle.js:27694), and [retry loop](/root/.t3/projects/keyora/node_modules/.pnpm/playwright-core@1.64.1/node_modules/playwright-core/lib/coreBundle.js:27805).

Vite8.3.6 HTTPS preview creates an HTTP/2 secure server with HTTP/1 fallback. APIRequestContext uses Node HTTPS requests, so this path can use the fallback rather than browser HTTP/2. See [Vite server creation](/root/.t3/projects/keyora/node_modules/.pnpm/vite@8.3.6_@types+node@26.6.6_esbuild@0.28.2_jiti@2.7.0/node_modules/vite/dist/node/chunks/node.js:14562) and [preview](/root/.t3/projects/keyora/node_modules/.pnpm/vite@8.3.6_@types+node@26.6.6_esbuild@0.28.2_jiti@2.7.0/node_modules/vite/dist/node/chunks/node.js:35689).

CI used Node24.22.2. Its version-pinned source initializes HTTP/1 fallback with HTTP options, defaults keep-alive timeout to5000ms and buffer to1000ms, and sums them for idle socket timeout. The preceding WebKit folder test's entire6.1second duration is consistent with that general interval, but its invitation response time and socket ID were not recorded. No precise expiry alignment can be inferred. Sources are [HTTP/2 fallback](https://github.com/nodejs/node/blob/v24.22.2/lib/internal/http2/core.js#L3287) and [HTTP/1 timeout defaults and application](https://github.com/nodejs/node/blob/v24.22.2/lib/_http_server.js#L524). Node's agent implementation also has buffering intended to reduce connection-reset races, but that does not establish this event's cause. See [agent buffering](https://github.com/nodejs/node/blob/v24.22.2/lib/_http_agent.js#L611).

## Executed transport counterexample

Ran `node docs/evidence/p05-completion/ci-transport/transport-probe.mjs` from the repository root using local Node26.13.0 and installed Playwright1.64.1. The synthetic Node HTTP/2 secure server allows HTTP/1, records actual TLS socket IDs and request headers, and deliberately closes a reused socket after recording a simulated invitation side effect. The simulation uses no product code, actual account, database or browser suite.

| Setup | Observed result | Simulated writes |
| --- | --- | --- |
| Default pooled context, retries0 | Login and invite use socket1; invite fails with the same socket-hang-up ECONNRESET error. |1|
| Connection close, retries0 | Login and invite use sockets2 and3; invite201; the cookie remains present. |1|
| Default pooled context, retries1 | First invite resets after its effect; automatic retry uses a new socket and returns201. |2|

[Executable probe](transport-probe.mjs) and [raw lifecycle/result JSON](transport-probe.json) retain the evidence. The reset condition is intentionally synthetic, not an idle-timeout reproduction. It proves that avoiding reuse removes this configured connection-lifecycle failure class and that retrying a non-idempotent write can duplicate its effect.

## Narrow next step and gotchas

Add only `Connection: "close"` to administration.newContext's extraHTTPHeaders. Keep the shared authenticated cookie jar and real HTTPS API request, preserve201 and response parsing assertions, and keep retries0. This prevents pooling that administrative connection between tests. It does not ignore errors, retry writes, change application behavior, or prevent arbitrary resets on fresh sockets.

Then rerun actual P05 flows on both engines and publish a fresh CI run. If resets recur on fresh administrative connections, inspect server/process logs and socket diagnostics instead of repeating this hypothesis or increasing timeouts. Do not claim a proven product race fix or a reproduced historical idle race from this simulation.

All probe contexts and the owned TLS server closed normally. No tracked files changed, product builds, project browser suites, deployment, merge or real-account access occurred.

The archived probe generates a temporary self-signed certificate, resolves Playwright from the repository root, writes its JSON next to the script, and removes the temporary TLS material. Parent reran that portable form successfully. The initial CI log in this directory preserves the failure with its fictional session-cookie diagnostic redacted.
