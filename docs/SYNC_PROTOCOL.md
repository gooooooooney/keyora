# Sync protocol v1

This describes the P03 D1 repository and the first P05 authenticated HTTP unit. P05 now connects the repository to real account sessions in the local application. The new API and envelope migration have not been deployed or verified on remote D1. Earlier isolated P03 remote evidence does not prove this new HTTP boundary. See [P05 verification](P05_VERIFICATION.md) for executed checks and limits.

## Authenticated vault API

The server derives the account ID from an uncached Better Auth session, active invitation and stored role. A superadmin has no additional access to another user's vault. The P03 diagnostic cookie and Bearer token cannot authenticate these endpoints.

| Method | Path | Result |
| --- | --- | --- |
| GET | `/api/v1/vault` | A complete encrypted snapshot with both key envelopes, or null if no vault exists. |
| POST | `/api/v1/vault` | Atomically create the account vault and save a stable creation receipt. |
| POST | `/api/v1/vault/mutations` | Submit the existing conditional encrypted-object mutation. |
| GET | `/api/v1/vault/requests/:requestId` | The account's saved creation or object result, or 404 when no receipt exists. |

Initialization accepts requestId, vaultId, generationId, masterEnvelope and recoveryEnvelope. Both envelopes bind the supplied vault ID and initial key revision 1, with their respective master and recovery purposes. The wrapped key ciphertext encodes 48 bytes as canonical unpadded Base64url. No plaintext passwords, recovery keys or client-supplied account IDs are accepted. The server cannot prove the two envelopes contain the same key or inspect encrypted business semantics.

One D1 batch inserts the receipt, current generation, account-unique vault and envelope row. Unique constraints and transaction rollback prevent partial or duplicate creation. Same-command retries return the original creation result even after subsequent object writes. Different commands or operations sharing the same account/request ID conflict.

Complete reads batch the existing snapshot query and the envelope query in one transaction. An existing vault with missing, malformed or mismatched envelopes is an integrity failure, not null. Unsupported, malformed or misidentified stored receipt results also fail closed. Restore HTTP and its result shape are deferred to P06.

POST requests require the exact configured Origin and reject cross-site Fetch Metadata. Initialization bodies are limited to 16 KiB, mutation bodies to 256 KiB. Responses are no-store and do not include raw storage errors. A 404 receipt lookup is not proof that an in-flight request will never commit; retry an uncertain request with the original ID and payload.

## Object mutation

The authenticated caller supplies a trusted account ID, a request ID, expected vault and key revisions, expected object revision, and a parsed encrypted object. The server hashes a deterministic JSON tuple of those values. One D1 batch claims the unique `(account_id, request_id)` receipt, conditionally increments the vault revision, writes the object with an expected-revision conflict condition, and records the response. Transaction guards force rollback if a required conditional write did not take effect. A retry with the same ID and digest returns the saved response. Reuse with a different digest is rejected. Stale vault, key, generation, or object revisions conflict.

The database stores ciphertext and metadata only. Object AAD binds ciphertext to vault, generation, object ID, kind, and object revision. Account ownership is enforced in the vault mutation predicate and snapshot query.

A null expected object revision means create, implemented as an INSERT that rejects an existing object. A numeric revision means update, implemented as a conditional UPDATE that cannot create an absent object. The transaction guard rejects a zero-row update and rolls back the vault revision and receipt.

## Snapshot and restore

A snapshot reads the active generation and its objects with one SQL statement. Restore creates an `uploading` generation that is invisible to snapshots. Accepted chunks advance its staging revision. Freeze binds a manifest digest and expected staging revision. Commit checks the expected vault revision, key revision, frozen generation, and manifest digest in one guarded batch, switches the active generation, and retires the old current generation. Failed guards roll back the batch. Mutations against retired generations fail the active-generation condition.

Generation creation is idempotent for the same account and generation ID. Retries return the revisions captured by the first creation without resetting progress or refreshing those revisions. The initial current generation cannot be treated as a restore creation retry.

Chunk receipts use the key `(vault_id, generation_id, chunk_id)` and reference the generation through `(vault_id, generation_id)`. Both normal and raced receipt lookups use the owning vault. Different vaults can safely use identical generation and chunk IDs.

A chunk contains at most 100 objects. Each object binds seven SQL parameters. Inserts group at most fourteen objects per statement, keeping each below D1's 100-parameter limit. All insert groups, the staging revision update, and the receipt remain in one batch. A failure in a later insert group rolls back earlier groups too.

## Credentials and evidence boundary

One-time credential consumption and failure increments use conditional SQL updates. The credential probes are separate from P04 account authentication. The P05 unit supplies local authenticated API evidence only. Its deployed configuration, remote D1 concurrency, quotas and performance remain unverified. Real-data use also requires the deferred KDF profile and P07 security review.
