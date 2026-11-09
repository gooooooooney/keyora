# Crypto protocol v1

This document describes the local P03 implementation. The protocol is not approved for production use. The Argon2id profile remains provisional until target-device measurements and the P03 parameter review are complete. The independent security review before real data belongs to P07.

## Key derivation

Passphrases are encoded as UTF-8 without normalization and must contain 1 to 4096 bytes. Argon2id v1.3 derives 32 bytes from a 16-byte random salt. The current fixture uses 64 MiB, three iterations, and four lanes. Accepted parameters are bounded to 64–256 MiB, 3–10 iterations, and 1–4 lanes. The output is imported as HKDF-SHA-256 input key material. HKDF uses the same salt and UTF-8 info `keyora:v1:<purpose>:<scope>` to derive a non-extractable AES-256-GCM key. Purposes are `master`, `recovery`, and `backup`.

The fixture profile is not a product default. Measure memory and latency on physical iPhone Safari before selecting an interoperable profile. The initial Argon2id-only vector uses a small test-only memory cost. The complete protocol fixture uses the provisional 64 MiB profile. Neither fixture establishes the device performance budget.

## Encryption

AES-256-GCM uses a fresh 12-byte nonce and a 128-bit authentication tag. The ciphertext field stores ciphertext followed by the tag. Decryption rejects invalid tags. Nonces are generated from the platform cryptographic random source.

Key-envelope AAD is UTF-8 JSON for the ordered array `["keyora-key-envelope",1,purpose,vaultId,keyRevision,kdf.algorithm,kdf.version,kdf.memoryKiB,kdf.iterations,kdf.parallelism,kdf.outputBytes,salt]`. Object AAD is UTF-8 JSON for `["keyora-object",1,vaultId,generationId,objectId,kind,revision]`. Array order and JSON encoding are protocol data. Changing identity, revision, algorithm, or KDF metadata makes authentication fail.

The envelope schema rejects unknown fields, versions, algorithms, and out-of-range KDF values. IDs and byte encodings are parsed at input boundaries. Base64url values are unpadded and must round-trip canonically.

## Vectors

Machine-readable inputs are in `tests/vectors/crypto-v1.json`; runnable checks are in `tests/vectors/`. The Argon2id vector uses a test profile. AES-GCM uses a NIST known-answer vector. The AAD test pins exact UTF-8 bytes. These vectors are the initial interoperability fixtures, not independent security review.

Complete protocol fixtures are in `tests/vectors/protocol-v1.json`. Run `python3 scripts/generate-p03-vectors.py` to regenerate them with system libargon2 and Python cryptography HKDF-SHA256 and AESGCM. The generator does not call product encryption code. It covers master and recovery envelopes, an encrypted object, and an encrypted backup with Unicode input. Fixed salts and nonces are for these fixtures only.

Run `pnpm test:vectors` for Node verification. Run `pnpm build` followed by `pnpm test:e2e tests/e2e/p03/protocol-vectors.spec.ts` for Chromium and WebKit verification. The tests decrypt independent expected outputs and reject modified passwords, key revisions, AAD, ciphertext, and backup nonces. See [P03 acceptance evidence](P03_FINAL_VERDICT.md) for results and limits.

## Browser execution

The P03 diagnostic page runs its complete crypto and database checks in a dedicated browser Worker. The page receives validated progress and report messages, not vault keys. Cancellation, timeout, and completion terminate the Worker. This is the diagnostic entry point, not the future authenticated vault integration. Hardware measurements and final KDF profile selection remain deferred to the user.
