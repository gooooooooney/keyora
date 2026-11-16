# Independent P05 snapshot identity recheck

The goal is to finish P05 and check PR6 merge readiness without automatic merge or deployment.

PASS+NOTES for exact HEAD ba077801e49114e0ebf8d38af99f53cb913952c3 against local origin/main 69ebecf3f2da55d47082f9e8a50c543c58290f3b. The previous blocking P2 is resolved. No additional proven blocker was found in this independent recheck. Operator UI review is still required before merge. This is same-provider independent verification, not a security audit or cross-model adjudication.

## Original objection and resolution

The prior full independent review of 42b9eb6 found that individually authentic old-generation ciphertext could enter a current-generation plaintext view. accountVaultSchema did not compare each object's vaultId and generationId with the enclosing snapshot. Authenticating an object's own AAD did not establish its membership in that snapshot. This was a decoder boundary defect, not evidence that the current SQL emits mixed generations and not proof of complete rollback protection.

The only product change in ba07780 is eleven lines at src/contracts/vault.ts:254. The refinement checks both fields on every object, including records and folders, before parsing returns AccountVault. It reports an issue at the invalid object index. No runtime guard, AAD, KDF, SQL, migration or diagnostic snapshot format changed.

The formal server GET uses readAccountVault in src/worker/db/snapshot.ts:78, which parses the account schema after its single D1 read batch. The production Worker in src/web/session/vault.worker.ts:5 constructs createVaultRuntime(createVaultTransport()). The transport parses raw snapshot JSON with accountVaultSchema.nullable() in src/adapters/http/vault/client.ts:82. All inspection, unlock, refresh, post-commit, conflict and reconciliation snapshot loads use this transport. Trusting the internal typed transport is appropriate. P03 diagnostic VaultSnapshot is a distinct contract and does not enter the formal account runtime.

The runtime waits for every decryption, validates inner IDs/revisions, duplicates, folder references and trash state, and only then adopts the full model. The new schema rejects mixed identities before this decoder runs. On inspect/unlock/refresh the resulting schema error becomes integrity and clears the model/key. Post-write dispatch can preserve the prior committed model with an unknown pending outcome after a failed readback. It still cannot adopt partial plaintext from the invalid candidate.

## Fresh counterexample and controls

identity-probe.ts is a new independent script importing this checkout's files through explicit absolute paths. identity-probe.mjs was freshly rebuilt here. Neither the frozen 42b bundle nor its old-worktree imports were run.

Every generated object uses real AES-GCM and is successfully decrypted with its own AAD before the raw candidate JSON is returned through the actual HTTP adapter to the runtime. Real Argon2 unwrap uses the committed fictional envelope. This probe supplies boundary inputs with a local fetch function; it is not represented as real authentication or storage acceptance. The real Cookie/browser/D1 suites run separately below.

The final probe has 17 checks, all passed, recorded in identity-complete.log.

- Four record/folder by foreign-vault/foreign-generation cases include a valid leading record before the invalid object. All parse unsuccessfully and return integrity with locked view and no fictional plaintext marker.
- Tampering either enclosing root identity, an envelope key revision or a dangling trash reference also returns integrity/locked.
- Duplicate objects, authenticated inner revision mismatch, missing folder reference, unknown domain field and trash/plaintext mismatch return invalid/locked with no partial plaintext.
- A coherent record plus folder opens. A coherent 1000-record snapshot opens, and all 1000 decoded records equal the independently decrypted expected data.
- Both positive controls are then refreshed with a mixed-generation folder. Both return integrity/locked and expose no marker.

The implementation's five regression cases also ran in the fresh 52-test unit suite. Its archived before-fix four failures plus one positive control remain historical evidence, not a new pre-fix execution in this checkout.

## Serialized verification

commands.jsonl records exact commands, start/end times and exit codes. Each named log retains stdout/stderr. Heavy runs never overlapped.

- pnpm check passed 145 files, TypeScript and dependency boundaries.
- pnpm test:unit passed 52 tests across 9 files.
- pnpm test:integration passed 70 tests across 7 files. It includes the real-ciphertext 1000-record folder transfer, every multi-chunk SQL rollback boundary, concurrent revisions, capacity, legacy CAS, isolation and scheduled GC races/failures.
- pnpm test:e2e:sync --project chromium passed 10 real functional flows.
- pnpm test:e2e:sync --project webkit passed 10 real functional flows.
- Each functional run skipped only the dedicated performance and recording cases. Recording was not rerun in this recheck.
- pnpm test:vectors passed 4 tests.
- pnpm test:p03:acceptance passed 10 D1 and 3 backup/crypto tests.
- pnpm test:boundaries passed all three actual build probes.
- pnpm test:e2e:sync:perf passed its dedicated 1000-record case.

Browser checks use the actual built Cloudflare Worker and browser crypto Worker, HTTPS, real Better Auth Cookie and isolated fictional D1. They do not replace crypto, authentication or storage. The unchanged harness retains zero retries. No KDF parameter or timeout was weakened. Three fresh runtime manifests share source digest 599ee17affae83d241479fbbfb35d1c680da1a817675a78a38ae0433cbbba1fb, unchanged before/after each run.

This recheck did not rerun demo, P04 mocked-auth page suites or standalone production/P04/demo builds. The previous full independent review's archived passes remain evidence only for its old head. Fresh P05 builds, current boundary probes, crypto/P03 suites and caller inspection cover the changed shared schema. No old CI is attributed to this head.

There were no product test failures in this recheck. Initial tooling attempts found python unavailable and rejected gh's unsupported baseRefOid field. python3 and supported gh fields were then used. The rejected gh invocation made no status observation; its log is retained. Neither issue caused a test retry or product change.

## Fresh performance

Local absolute-budget PASS. Save acknowledgment median is 464.685ms, range 409.036 to 1023.750ms, over five samples. Second-context explicit refresh median is 403.740ms, range 340.309 to 453.315ms, over five alternating samples. Both meet the 2000ms median budget.

Raw samples and a separate profile are in fresh-evidence/performance. Independent recomputation in evidence-summary.json confirms exactly 1000 objects in every sample, revisions 2, 3, 4, 5 and 6, actual successful POST and GET requests within each measured activation, and zero recorded failures. The probe independently verifies complete 1000-record plaintext equality. The production decoder also awaits all object decryption before publishing the changed record. Setup, fixture encryption, KDF and separate profiling are outside latency samples; actual save crypto, authentication, HTTP, D1 and refresh decryption remain inside.

The machine has two cores. Just before this isolated run, uptime load was 1.89, 1.78, 1.10, reflecting preceding verification; no other heavy review process was active. The harness records load again in samples.json. Browser video is disabled for this measurement. Local scheduling noise, warmup and shared-machine background processes remain limitations.

The raw trace independently reproduces RunTask activity totals including CrRendererMain 171.495ms and DedicatedWorker 53.656ms. These are activity totals, not exclusive wall time or evidence of a sole limiting resource. Causal attribution is inconclusive. There is no speedup, regression or remote/device latency claim.

## Actual PR observation and gates

One successful status read at 2026-11-15 approximately 14:25 UTC observed OPEN, the exact reviewed head, MERGEABLE, CLEAN, empty reviewDecision and no submitted reviews. CI verify was COMPLETED/SUCCESS, completed 2026-11-15T14:25:01Z, run 43723485098, job 132840290758. See ci-observation.log and commands.jsonl. No later state is inferred. No watch or polling occurred, and no PR comment was posted.

The original full FAIL is retained unchanged. The old WebKit fake-clock timeout cause and historical CI fixture ECONNRESET cause remain unproven; current passes do not establish their causes. The Date-only idle lifecycle and Connection-close fixture change are assessed only within their observed tests. Synthetic failure-class evidence does not establish a historical cause. The server-visible deletedAt/purgeAt metadata is intentional under the original architecture.

Operator review of the existing interaction screenshots and 43-second success/failure recording remains required. This verdict does not authorize merge. Physical iPhone/final KDF validation, remote D1 performance, receipt retention policy, P06 UI and P07 security/real-data approval remain separate. No deploy, remote migration, real credential/account access, source edit, commit, push, merge or delegated work occurred.

## Evidence and source preservation

assessment.md records caller assessment and the principle choices. Boundary Discipline placed validation at the external account snapshot boundary. Type System Discipline required tracing raw input into AccountVault. Prove It Works required direct fresh counterexamples and real browser/D1 behavior. Explain the Number and Benchmark Checklist limited performance claims to verified local work. No-comments inspection found no issue in the fix or added test; delegation was skipped under the explicit no-subagents instruction.

original-evidence preserves pre-run evidence. fresh-evidence preserves all post-run harness artifacts before restoration. Per-engine results/runtime JSON, raw logs, the runnable probe and commands.jsonl are under this directory. finish.py restored only this checkout's nine harness-overwritten tracked evidence files byte-for-byte from the original copy. restored-evidence.json records their hashes. Final git status is empty. HEAD remains ba077801e49114e0ebf8d38af99f53cb913952c3 and src tree remains 6d4868f2d7b7a3bd5a4e561a35dddfa573a3a365. Generated ignored builds and test output remain local.

PR https://github.com/gooooooooney/keyora/pull/6, head ba077801e49114e0ebf8d38af99f53cb913952c3, checks and reviews fresh local verification PASS; exact-head CI SUCCESS; independent recheck PASS+NOTES; no submitted GitHub reviews observed; operator UI review pending
