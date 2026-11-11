# P05 backend finish

Goal is to finish the remaining P05 behavior before determining merge readiness. Backend work is ready for parent integration. No commit, push, PR action, build, browser run, deployment, remote write or real-credential access occurred.

## Inherited implementation verified

The previous owner had implemented shared batch/GC schemas, chunked atomic D1 batches, shared receipt lookup, production capacity preflight for the original mutation endpoint, GC sidecar reads, migration0005 and scheduled purge. I retained that implementation after source review and actual runtime verification.

## Corrections

1. The purge race fixture used to prepend restore statements inside the purge batch. That changed result indices, so the returned removed count read the restore UPDATE's meta.changes. The purge itself had retained the restored object. The fixture now executes the real authenticated restore request as a separate transaction after due selection and before purge CAS. It asserts zero removals, revision2, one preserved object and empty trash sidecar. No production purge change was necessary.
2. The capacity test combined an8MiB rejection,8.5MiB imported state, many large JSON seed transfers, multiple complete8MiB HTTP snapshot reads and several repair writes under one5second case. It is now two independent behaviors. The repair seed binds one128KiB ciphertext and small row indices to create the same65row state, then asserts actual DB count/byte aggregates rather than fetching the entire payload just to count. Both original capacities remain unchanged, every request/repair assertion remains, and test timeout/KDF/runtime settings were not increased or weakened.
3. The batch expectedVaultRevision schema previously allowed Number.MAX_SAFE_INTEGER even though the result increments it. That could construct a nonrepresentable result at the extreme stored boundary. It now caps the expected value at MAX_SAFE_INTEGER-1, with an invalid raw HTTP command assertion. Contract names and shape stay unchanged.
4. Strengthened the1000record transfer proof to decrypt all1000 resulting objects and compare each ID, null folder, revision2 and expected fictional password. Added same-request replay with changed deletion metadata, verifying409 and unchanged trash state.

## Verification

- Three focused failure/boundary scenarios pass with original test timeouts. repros.log.
- All vault integration tests passed39/39. vault.log.
- Full integration passed70/70 after the product/schema correction. integration-all.log.
- P03 acceptance passed10D1 plus3crypto/backup cases. p03-acceptance.log.
- After the final stronger test-only assertions, the1000record and receipt scenarios passed2/2. stronger-proof.log. Other cases and product code were unchanged after full integration.
- Scoped Biome checked18files without changes. biome-final.log.
- TypeScript noEmit passed at the current peer snapshot. types.log is empty and the process exited0.
- git diff --check passed.

## Handback

Product checks still needed from parent are the actual full browser flows,1000record user-facing performance, screenshots/video, final all-owner static checks, independent final review and CI. Backend runtime evidence does not certify those or remote production acceptance. The shared API contract is stable for frontend and harness owners.

Fix Root Causes shaped the corrected external race setup instead of changing correct purge logic. Type System Discipline added a representable revision-advance bound. Runtime assertions inspect actual D1 rows and decrypt every transferred object.
