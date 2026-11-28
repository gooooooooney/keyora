import { gcm } from "@noble/ciphers/aes.js";
import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { CryptoProvider } from "../../../../src/core/crypto/engine";

export type NativeArgon2Fn = CryptoProvider["argon2id"];

export function createMobileCryptoProvider(options: {
  randomBytes: (length: number) => Uint8Array;
  nativeArgon2?: NativeArgon2Fn;
}): CryptoProvider {
  return {
    randomBytes(length) {
      return options.randomBytes(length);
    },
    async argon2id(input) {
      if (options.nativeArgon2) {
        return options.nativeArgon2(input);
      }
      return argon2idAsync(input.password, input.salt, {
        t: input.iterations,
        m: input.memoryKiB,
        p: input.parallelism,
        dkLen: input.hashLength,
        version: 0x13,
      });
    },
    async hkdfSha256({ ikm, salt, info, length }) {
      return hkdf(sha256, ikm, salt, info, length);
    },
    async aesGcmEncrypt({ key, plaintext, nonce, associatedData }) {
      return gcm(key, nonce, associatedData).encrypt(plaintext);
    },
    async aesGcmDecrypt({ key, ciphertext, nonce, associatedData }) {
      return gcm(key, nonce, associatedData).decrypt(ciphertext);
    },
    async sha256(data) {
      return sha256(data);
    },
  };
}
