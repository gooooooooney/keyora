# Encrypted backup format v1

The encrypted backup is JSON with exactly these fields:

```json
{
  "format": "keyora-backup",
  "version": 1,
  "cipher": "AES-256-GCM",
  "kdf": {
    "algorithm": "Argon2id",
    "version": 19,
    "memoryKiB": 65536,
    "iterations": 3,
    "parallelism": 4,
    "outputBytes": 32
  },
  "salt": "base64url-encoded-16-byte-salt",
  "nonce": "base64url-encoded-12-byte-nonce",
  "ciphertext": "base64url-encoded-ciphertext-and-128-bit-tag"
}
```

Base64url is unpadded and canonical. The UTF-8 JSON plaintext is validated against the vault domain schema before export and after decryption. Plaintext is limited to 16 MiB; the complete UTF-8 JSON backup is limited to 24 MiB. Inputs with extra fields, unsupported versions, invalid KDF bounds, malformed encoding, invalid tags, or invalid decrypted domain data are rejected before replacement can occur.

Import caps the encoded ciphertext at the unpadded base64url length of 16 MiB plus the 16-byte GCM tag before deriving a key. It also checks decrypted plaintext size before parsing JSON. Byte fields are decoded canonically before key derivation.

The key is derived with the backup purpose and scope `file`. AAD is UTF-8 JSON for the ordered array `["keyora-backup",1,"AES-256-GCM",kdf.algorithm,kdf.version,kdf.memoryKiB,kdf.iterations,kdf.parallelism,kdf.outputBytes,salt]`. Salt and nonce are newly generated for each export.

The demo's plaintext backup remains a separate fictional-data feature. This format is provisional pending physical-device KDF measurement and independent protocol review.
