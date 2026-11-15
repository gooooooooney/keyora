# P05 final browser verification

Goal is to complete P05 verification and assess merge readiness. This report does not approve merge or deployment.

## Harness changes in this finish pass

- `tests/e2e/sync/flows.spec.ts` now asserts categories are disabled while an actual committed batch response is held, retains editor and draft without discard dialog, then checks acknowledgement, category switch and no editor/detail resurrection. Actual snapshot has vault revision2, exactly one object at revision2, and exactly one intercepted batch write.
- New real folder-draft header-navigation regression requires warning, cancel retaining input, confirm discarding and locking, then a healthy actual unlock with no ghost folder/object.
- Idle verification advances Date only, lets the actual interval close the actual Worker, then restores advancing wall time and asserts an actual successful unlock with a newly created Worker. Real request/Worker/console diagnostics are attached.
- `tests/e2e/sync/performance.spec.ts` rejects disabled DOM button activation and only captures request starts at or after each sample wall start for both POST save and GET explicit refresh.
- `playwright.p05.config.ts` disables video only when KEYORA_P05_PERF=1. Functional and dedicated review recordings retain video. No product timeout or KDF changes.

## Observed functional results

`pnpm test:e2e:sync --project chromium` passed10 functional cases and deliberately skipped2 dedicated performance/video cases.

`pnpm test:e2e:sync --project webkit` passed10 functional cases and deliberately skipped2 dedicated performance/video cases.

Both runs built actual Cloudflare Worker/browser assets and used real cookie auth, Worker Argon2id/AES-GCM and an isolated fictional D1 database on self-signed local HTTPS. Source digest remained unchanged during both runs and matched across them, 0fba6d302ac1ef60fead39fdacf1c99665da8ae91f829627da449e46605d01fd. Subsequent harness changes exclude benchmark video, correct the preexisting auth preference expectation and add the separately committed reference-baseline script. No product behavior changed after functional verification.

Per-engine results and runtime reports are `docs/evidence/p05-completion/{results,runtime}-functional-{chromium,webkit}.json`. Logs are in `docs/evidence/p05-completion/logs/functional-{chromium,webkit}.log`.

## Preserved nonpassing observations

The initial `--project chromium --grep 'typed folder draft'` correctly failed before the product patch. The warning dialog never appeared and actual account security page was already rendered. Red screenshot/video/context and matching unchanged runtime digest remain under `/tmp/keyora-p05-completion/final-validation/folder-draft-red/`.

An earlier combined functional run observed one WebKit20s timeout while post-idle unlock remained busy. That unchanged case passed a subsequent traced isolated run. This does not prove its cause. The earlier full command also ended with SIGTERM143 before its final report, leaving the owned preview child; exact owned processes were terminated. Termination cause is unproven. Raw log and failing screenshot/video/context remain under `final-validation/functional-incomplete/`.

The revised Date-only probe passed on actual WebKit. Worker was present before idle, closed after the real interval, absent while locked, then recreated. An actual GET vault returned200 and full unlock completed. No console or page errors were recorded. A trace and scheduling.json are retained under `final-validation/navigation-webkit-date-only/`. Full revised Chromium and WebKit projects both passed. These observations do not establish that a production timing bug was fixed.

## Performance and recording

`KEYORA_P05_PERF=1 pnpm test:e2e:sync --project chromium --grep performance` passed. Five actual UI save acknowledgements had median436.93ms, range413.74–991.28ms. Five alternating second-context explicit refreshes had median395.46ms, range389.78–435.59ms. Each sample verified1000 real records, committed revisions2 through6 and200 responses. Failures were zero. Both local median budgets of2000ms passed.

Raw samples, statuses, wire times and separate excluded Chromium trace are in `docs/evidence/p05-completion/performance/`. Renderer task totals were174.24ms and dedicatedWorker task totals55.06ms in that separate trace. This does not establish a causal bottleneck. Attribution remains inconclusive and no speedup is claimed.

`KEYORA_P05_RECORD=1 pnpm test:e2e:sync --project chromium --grep 'review recording'` passed. `docs/evidence/p05-completion/review/flow.mp4` is43.08seconds and244585bytes, showing confirmed save, actual offline draft and lock cleanup. FFprobe validated duration inside30–60seconds.

Both dedicated runs retained unchanged source digests within each run. Runtime reports, result reports and raw logs are in docs evidence. Benchmark video was disabled while the separate review recording remained enabled.

## Committed reference baseline

`node scripts/p05-auth-baseline.mjs` passed at committed head1102904ab4fd229d68bdc45e814bcc472c48b35f against trunk69ebecf3f2da55d47082f9e8a50c543c58290f3b. Source was clean at both ends. Git-tree loading, current-source bundles, real D1 provisioning, invites, password hashing, real HTTPS cookies and exact public-session assertions all executed.

Five alternating common-login samples per version had trunk median289.14ms, range270.86–354.99ms, and head median304.85ms, range277.67–335.11ms. Public-session GET medians were54.12ms trunk and76.23ms head, with ranges46.80–79.77ms and52.93–94.00ms. Every measured login and session GET returned200, each login added exactly one D1 session, and zero failures occurred.

Trunk vault API returned404 with and without a real session. Head returned200/null with the real member session and401 without one. Thus vault performance has no corresponding trunk endpoint to compare.

The separate excluded Node inspector profile and raw10 samples are retained under `docs/evidence/p05-completion/auth-baseline/`. Causal attribution remains inconclusive because native crypto threads and the separate workerd D1 process are outside the Node CPU profile. No speedup is claimed, and this Node transport reference is separate from the built Worker/browser1000-record budget.

All owned active processes stopped. The interrupted-run isolated fictional temp state was removed after preserving its browser failure evidence.

No remote performance, physical iPhone result, production deployment, security audit, merge, push, or real-account access is implied.
