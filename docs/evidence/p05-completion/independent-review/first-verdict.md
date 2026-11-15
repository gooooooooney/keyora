# Full P05 independent review

The goal is to finish P05 and determine whether PR6 can merge. Reviewed HEAD is 42b9eb6dca75c445451acdaa4f149387f4c4f4a3 against origin/main 69ebecf3f2da55d47082f9e8a50c543c58290f3b. Both were verified locally before review. The src tree is 39500adb048f3292e1c6638255fe8a06c09de821.

## Verdict

FAIL. One proven snapshot validation defect blocks the P05 completion claim. No merge, push, application/test/contract/config edit, remote migration, deployment, real account access, PR watch, or delegated agent was performed. This is an independent same-provider Codex review, not cross-model review or a security audit.

## Blocking finding

P2. Reject objects from a different generation before exposing the snapshot.

Location is src/contracts/vault.ts:253 and src/web/session/vault-runtime.ts:105. accountVaultSchema validates envelope/root identity and trash/object references, but never compares object.vaultId and object.generationId with the enclosing snapshot. decode authenticates each object against its own AAD and validates its inner record ID/revision, which cannot establish membership of the enclosing snapshot.

The local probe uses the committed fictional key envelope, real Argon2 unwrapping, and real AES-GCM encryption of a valid record under a different generation. The enclosing root has generation c16608ea-8bda-4157-8d06-80ebfd97b3e5 while the object authenticates generation 00000000-0000-4000-8000-000000000001. accountVaultSchema.safeParse returns success. An unlock returns kind=result, view.kind=open and exposes the old-generation plaintext under the current root generation.

Reproduce from the reviewed repository root.

```sh
pnpm exec esbuild /tmp/p05-full-independent-review/identity-probe.ts --bundle --platform=node --format=esm --outfile=/tmp/p05-full-independent-review/identity-probe.mjs
node /tmp/p05-full-independent-review/identity-probe.mjs
```

The probe and exact output are identity-probe.ts and identity.log in this directory. It supplies a candidate snapshot at the runtime input boundary. This is a focused decoder check using actual cryptography, not a browser/authentication/database acceptance test. No authentication or cryptography is replaced in the functional browser suites. No claim is made that today's SQL snapshot query normally emits mixed generations. The query constructs coherent headers from current rows. The defect is accepting an externally supplied inconsistent snapshot instead of rejecting it, as required by the completion design. A valid old-generation ciphertext can authenticate with the same library key after a generation switch. Individual-object AEAD does not perform the missing root/object comparison. This is narrower than proving freshness against complete snapshot rollback, which remains outside this review's guarantee.

Require matching root vault and generation identity for every object at the external snapshot boundary, with a regression that uses an otherwise valid authenticated old-generation object and verifies no plaintext view. Recheck full P05 after a fix. No fix was made under this read-only assignment.

## Independent source assessment

The full base-to-head change was reviewed, including the API work predating 6854928, backend 6854928, client 32f9e86, harness 1102904, evidence 1293528 and the fixture change at 42b9eb6. The earlier 00eeefd API-only verdict is not reused as coverage.

The task runtime owns key bytes, committed plaintext and pending encrypted requests. The bridge rejects late messages after close, removes pending callbacks and terminates the worker. The hook advances its generation and checks it on replies; workspace callbacks also check epochs. UI state lives in remounted entry/workspace components. Setup presents the recovery key before the POST and requires saved confirmation plus its suffix. The decoder checks strict record/folder fields, duplicate IDs, inner record revision and ID, folder references and GC sidecars. The missing enclosing generation comparison above remains an exception to the claimed full identity validation.

Editor baselines remain fixed through refresh. Unknown saves retain the original command and request ID; missing receipt is not treated as proof of failure. Conflict decisions require a later explicit save, and absent remote records receive a fresh ID. Record and folder drafts participate in route-leave protection. Busy writes block category transitions. HTTP unavailable errors preserve current data/drafts while expired account responses clear and terminate the vault.

Batch digest includes the operation domain, account, full identity, revisions and sorted targets. Receipt, vault CAS, per-target predicates and writes share one D1 batch. JSON chunks are UTF-8 bounded and do not bind a parameter per record. Preflight capacity and legacy writes remain coupled to exact CAS; an intervening write cannot bypass capacity at the old revision. Delete-only operations reduce an oversized generation. Snapshot objects, envelopes and GC metadata share one read batch. Scheduled GC checks selected vault/key/generation revisions and its transaction marker before deletion, and increments only on a due current-generation change. GC deletedAt/purgeAt visibility matches the original architecture and is intentional.

Account identity comes from the uncached authenticated session, invitation and role row. Client IDs do not select owners. The production shell's account changes and logout lock the vault. Build boundary checks prevent browser-to-server and production-to-demo dependencies. P06 recovery/backup UI and P07 security/real-data approval remain separate gates.

## Evidence and honesty

The canonical decisions.tsv and completion design/verification were read against raw logs, browser JSON, samples and trace. Archived functional reports show ten passes per engine, and archived samples show exactly 1000 objects at vault revisions 2 through 6, all successful requests and zero recorded failures. Recalculation reproduces the documented medians and ranges. The raw trace reproduces renderer RunTask 174.241ms and DedicatedWorker 55.062ms. Neither sum establishes a causal bottleneck, speedup or regression. The video is H.264, 1280 by 800 and exactly 43.08 seconds according to ffprobe. The mobile conflict screenshot was inspected directly. Existing screenshots/video still require the operator's own UI review.

The retained folder-draft failure is meaningful and the final test checks cancel preserves text and explicit discard clears it. The earlier stale-save test tried to click a disabled category; the revised test asserts the busy control is disabled and checks one write/revision 2 after acknowledgement. The old WebKit fake-clock unlock timeout has no proven cause. The revised Date-only idle probe waits for the actual interval and checks worker closure, replacement and unlock. Do not describe that as a demonstrated product race fix.

The historical CI ECONNRESET happened in member invitation setup, before the navigation body, and is distinct from the old idle timeout. The last commit only adds Connection: close to the admin fixture; there is no retry, timeout increase or product change. The portable synthetic probe deliberately closes a reused connection after a side effect. It demonstrates a failure class and retry duplication risk, not the historical CI cause. That cause remains unknown.

One actual PR status read observed the exact reviewed head, MERGEABLE, merge state UNSTABLE, no reviews, and verify IN_PROGRESS in run 43670153993, job 132678195921. See ci.log. This observation is timestamped in commands.tsv. No later status is inferred and no green claim is made.

Prove It Works changed the review by requiring real browser and D1 checks plus the concrete decoder counterexample. Type System Discipline prompted checking relationships between independently parsed snapshot identities. Benchmark Checklist and Explain the Number restrict performance conclusions to a local absolute budget with verified work; causal attribution remains inconclusive. Delegation suggested by auxiliary skills was skipped under the explicit no-subagents instruction. Comment scanning found no actionable suppression or constraint-comment finding; no source was edited.

## Verification

Exact executed commands, timestamps and exit codes are in commands.tsv and results.tsv. Each command's full stdout/stderr is a separate log. The first integration invocation overlapped the end of unit checks and hit a 10-second beforeAll import timeout, with 55 passed and 15 skipped. That failure is retained in integration.log. Both suites were then rerun serially without changing source or timeouts, yielding 47 unit and 70 integration passes. This is an execution mistake and subsequent clean rerun, not a product fix or proof of the timeout cause.

Fresh verification continues below once each serialized process completes.

Fresh checks completed at the unchanged reviewed HEAD.

- pnpm check passed, 144 files plus types and dependency boundaries.
- Serial pnpm test:unit passed 47 tests.
- Serial pnpm test:integration passed 70 tests, including 1000-record transfer with every plaintext checked, each multi-chunk SQL rollback boundary, quotas, legacy CAS, GC failure and restore races.
- pnpm test:vectors passed 4 tests.
- pnpm test:p03:acceptance passed 10 D1 and 3 backup/crypto tests.
- pnpm test:boundaries passed all three actual build probes.
- Separate pnpm test:e2e:sync --project chromium and --project webkit each passed 10 functional cases. Each skipped only the dedicated performance and recording case. Both fresh runs retained digest 9efd050cba669b18a778e84784e86f6e905bd6e358a179b24b1ed6e56f6ab9a8 without in-run source changes.
- pnpm test:e2e:sync:perf passed its dedicated actual 1000-record case.
- pnpm build:p04, pnpm test:e2e:auth with 12 tests, pnpm build:production and pnpm build all passed. P04 auth-page tests mock the account HTTP contract. They are supplementary page regressions, not substitutes for the real Cookie P05 flows.

Fresh performance is a local budget PASS, with causal attribution inconclusive. Save acknowledgement median 409.28ms, range 395.18 to 907.66ms across 5 samples. Explicit second-context refresh median 296.69ms, range 284.82 to 1033.85ms across 5 samples. Both medians meet the 2000ms local budget. The five alternating samples contain exactly 1000 objects, vault revisions 2, 3, 4, 5 and 6, successful actual POST and GET requests inside the measured intervals, and zero failures. The harness checks request start time against each timed activation and waits for acknowledged plaintext. Setup and KDF are excluded; crypto, full decryption, authentication, HTTP and D1 remain real. Browser video is disabled only in this dedicated measurement.

The fresh raw profile was parsed independently. Active RunTask totals in milliseconds are [["CrRendererMain", 179.49900000000005], ["CrRendererMain", 115.542], ["ThreadPoolForegroundWorker", 106.67600000000003], ["DedicatedWorker thread", 58.857999999999976], ["ThreadPoolForegroundWorker", 38.653], ["ThreadPoolForegroundWorker", 20.126]]. These are activity totals, not exclusive wall time or proof of the limiting resource. There is no speedup or regression claim. No competing heavy review command ran during this benchmark. Its recorded 2-core load average was 2.12, 1.39, 0.95 following browser work. CPU noise and all local-runtime limits remain relevant.

The existing 92-demo/browser-vector passes and one preexisting WebKit clipboard skip were inspected as retained evidence, not freshly rerun in this review. The common-login A/B reference was inspected at its recorded 1102904 head, not rerun or relabeled as a current-head comparison. Its overlapping ranges and incomplete profiler coverage do not support causal attribution.

Artifacts are commands.tsv, results.tsv, all named .log files, reviewed.diff, scope.txt, identity-probe.ts, identity-probe.mjs, evidence-check.py, finish-artifacts.py, summary.json, per-engine runtime/results JSON, performance/samples.json and performance/refresh-profile.json. committed-evidence contains the original evidence before reruns. fresh-evidence contains the complete post-rerun evidence before restoration. Ten harness-overwritten tracked evidence files were restored byte-for-byte from that saved copy, recorded in restored-evidence.json. Final git status is empty, HEAD and src tree are unchanged. Generated ignored build/test output remains local.

The independent decoder counterexample is not covered by the green existing assertions. Therefore the completion document's claim of complete identity validation needs correction along with the code before an independent PASS can be issued. User UI review, exact-head completed CI, physical-device/final KDF verification and P07 approval remain distinct gates. No merge authorization is provided. No PR comment was posted.

PR https://github.com/gooooooooney/keyora/pull/6, head 42b9eb6dca75c445451acdaa4f149387f4c4f4a3, checks and reviews local checks passed after serial rerun; independent review FAIL; CI IN_PROGRESS at sole status observation; operator UI review pending
