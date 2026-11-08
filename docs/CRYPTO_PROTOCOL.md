# Crypto protocol v1

This document describes the local P03 implementation. The protocol is not approved for production use. The Argon2id profile remains provisional until target-device measurements and independent review are complete.

## Key derivation

Passphrases are encoded as UTF-8 without normalization and must contain 1 to 4096 bytes. Argon2id v1.3 derives 32 bytes from a 16-byte random salt. The current fixture uses 64 MiB, three iterations, and four lanes. Accepted parameters are bounded to 64–256 MiB, 3–10 iterations, and 1–4 lanes. The output is imported as HKDF-SHA-256 input key material. HKDF uses the same salt and UTF-8 info `keyora:v1:<purpose>:<scope>` to derive a non-extractable AES-256-GCM key. Purposes are `master`, `recovery`, and `backup`.

The fixture profile is not a product default. Measure memory and latency on physical iPhone Safari before selecting an interoperable profile. The Argon2id vector deliberately uses a small test-only memory cost; it does not validate the production profile.

## Encryption

AES-256-GCM uses a fresh 12-byte nonce and a 128-bit authentication tag. The ciphertext field stores ciphertext followed by the tag. Decryption rejects invalid tags. Nonces are generated from the platform cryptographic random source.

Key-envelope AAD is UTF-8 JSON for the ordered array `["keyora-key-envelope",1,purpose,vaultId,keyRevision,kdf.algorithm,kdf.version,kdf.memoryKiB,kdf.iterations,kdf.parallelism,kdf.outputBytes,salt]`. Object AAD is UTF-8 JSON for `["keyora-object",1,vaultId,generationId,objectId,kind,revision]`. Array order and JSON encoding are protocol data. Changing identity, revision, algorithm, or KDF metadata makes authentication fail.

The envelope schema rejects unknown fields, versions, algorithms, and out-of-range KDF values. IDs and byte encodings are parsed at input boundaries. Base64url values are unpadded and must round-trip canonically.

## Vectors

Machine-readable inputs are in `tests/vectors/crypto-v1.json`; runnable checks are in `tests/vectors/`. The Argon2id vector uses a test profile. AES-GCM uses a NIST known-answer vector. The AAD test pins exact UTF-8 bytes. These vectors are the initial interoperability fixtures, not independent security review.
