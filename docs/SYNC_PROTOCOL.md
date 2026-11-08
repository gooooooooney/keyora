# Sync protocol v1

This is the local P03 D1 repository contract. It is not wired to production authentication or a deployed Worker. The local Miniflare integration suite is not evidence of remote D1 behavior.

## Object mutation

The authenticated caller supplies a trusted account ID, a request ID, expected vault and key revisions, expected object revision, and a parsed encrypted object. The server hashes a deterministic JSON tuple of those values. One D1 batch claims the unique `(account_id, request_id)` receipt, conditionally increments the vault revision, writes the object with an expected-revision conflict condition, and records the response. Transaction guards force rollback if a required conditional write did not take effect. A retry with the same ID and digest returns the saved response. Reuse with a different digest is rejected. Stale vault, key, generation, or object revisions conflict.

The database stores ciphertext and metadata only. Object AAD binds ciphertext to vault, generation, object ID, kind, and object revision. Account ownership is enforced in the vault mutation predicate and snapshot query.

## Snapshot and restore

A snapshot reads the active generation and its objects with one SQL statement. Restore creates an `uploading` generation that is invisible to snapshots. Accepted chunks advance its staging revision. Freeze binds a manifest digest and expected staging revision. Commit checks the expected vault revision, key revision, frozen generation, and manifest digest in one guarded batch, switches the active generation, and retires the old current generation. Failed guards roll back the batch. Mutations against retired generations fail the active-generation condition.

## Credentials and evidence boundary

One-time credential consumption and failure increments use conditional SQL updates. This implementation supplies local D1 behavior only. Remote D1 transaction semantics, deployment configuration, authentication integration, and live concurrency remain unverified and block production use.
