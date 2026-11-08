# P03 implementation workflow

## Scope

P03 proves encryption formats, backup parsing, and D1 commit invariants with fictional data. It does not enable production authentication, deploy a Worker, provision a remote database, or accept user secrets.

The local definition of done is:

- Versioned crypto and backup inputs reject unknown versions, unsupported algorithms, oversized parameters, malformed encoding, and authenticated-data changes.
- Shared vectors reproduce key derivation, envelope encryption, object encryption, and backup round trips.
- Local D1 tests prove owner scoping, stale-write rejection, request idempotency, failed-batch rollback, consistent snapshot selection, and restore generation switching.
- Repository checks and P03 unit, integration, and vector commands pass.
- Documentation states which claims are local evidence and which gates still need physical-device or isolated remote-service evidence.

P03 cannot receive a full acceptance verdict from this host. Physical iPhone Safari KDF performance and isolated remote D1 behavior remain explicit gates.

## Work units

1. Capture the current check, unit, integration, and build baseline. Record the source and environment boundaries.
2. Define typed crypto envelopes, object identities, backup manifests, and byte encodings. Add deterministic vectors before consumers.
3. Implement client-side envelope, object, and backup operations against those shapes. Reject bounds violations before expensive derivation.
4. Add D1 schema and repository operations. Keep the deployable Worker config free of D1 bindings. Configure only the local integration runtime.
5. Exercise stale writes, retries, failure rollback, snapshots, chunk retries, freeze, and generation activation in real local D1 tests.
6. Write the three protocol documents from the implemented shapes and vectors. Record local results and open device/remote gates.
7. Run checks, inspect the diff, and hand over the evidence without marking the full milestone verified.

## Design constraints

- Keep `core` independent of React, Hono, and D1.
- Keep the demo plaintext backup separate from the real encrypted backup format.
- Parse untrusted formats at the boundary and pass typed values to crypto and database logic.
- Bind encryption to protocol version and object identity with deterministic associated-data encoding.
- Treat every D1 conditional write as fallible even when SQL reports zero changed rows. A transaction guard must force rollback if a required condition did not hold.
- Put object writes, vault revision changes, and mutation receipts in one atomic batch.
- Keep restore data invisible until a frozen staging generation passes its commit guards.
- Do not claim local Miniflare behavior proves remote D1 behavior.

## Chosen module shapes

The crypto protocol uses branded vault, generation, object, and account IDs. Zod schemas parse JSON and stored envelopes at the boundary. Internal functions accept parsed envelope types and byte arrays.

- `src/core/crypto/protocol.ts` owns version literals, bounded Argon2id parameters, envelope/object schemas, and associated-data encoders.
- `src/core/crypto/encoding.ts` owns canonical UTF-8 and base64url conversion.
- `src/core/crypto/keys.ts` derives a 256-bit wrapping key from a password with Argon2id, then applies HKDF domain separation for master, recovery, and backup purposes.
- `src/core/crypto/aead.ts` owns AES-256-GCM encrypt/decrypt with fresh 96-bit nonces and 128-bit tags.
- `src/core/crypto/vault.ts` owns key wrapping and object encryption tied to vault, generation, object, type, and revision.
- `src/core/backup/format.ts` owns the size-limited encrypted backup envelope and validates decrypted `VaultData` before returning it.
- `src/contracts/` owns wire request and response schemas without exposing D1 row types.
- `src/worker/db/` owns D1 row schemas, SQL, and transaction construction. Its public operations take a trusted account ID and parsed command.

The current parameter set is a candidate fixture of Argon2id version 0x13, 64 MiB, three passes, four lanes, a 16-byte salt, and a 32-byte output. RFC 9106 lists 64 MiB, three passes, and four lanes as its memory-constrained recommendation. This does not finalize the product setting. Device measurements and review remain required.

The D1 mutation shape is a single transaction. It claims a unique `(account_id, request_id)` receipt, conditionally advances the vault revision, then creates or conditionally updates the object. Transaction markers and CHECK guards verify the resulting state and force rollback on a zero-row update. A receipt uniqueness conflict is resolved by reading the winner and comparing the request digest.

The restore shape is a state machine: `uploading -> frozen -> current -> retired`, with `aborted` as a reserved terminal state. The staging revision increments for accepted chunks. Freeze uses a staging revision guard and records the manifest digest. Commit checks vault revision, key revision, and frozen state before activating the generation and storing the receipt. Creation retries preserve the original captured revisions. Chunk receipts are scoped by vault, generation, and chunk ID. At most fourteen seven-parameter objects are inserted per SQL statement within the same atomic batch.

## Throughput checkpoint

- Blocking first steps: local-only boundary, source grounding, baseline checks, and finalized data shapes precede implementation.
- Independent workstreams: crypto, backup, and vectors; D1 schema and repository. Contracts and protocol docs follow the shared identifiers and invariants.
- Shared mutable state: browser crypto and Worker/D1 implementations stay independent and meet through versioned contracts and vectors.
- Smallest safe decomposition: one owner keeps protocol decisions coherent. Crypto and D1 files remain separate modules so their implementation can proceed without sharing mutable files.
