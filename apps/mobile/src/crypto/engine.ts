import { argon2idAsync } from "@noble/hashes/argon2.js";
import { getRandomBytes } from "expo-crypto";
import { createCryptoEngine } from "../../../../src/core/crypto/engine";
import { createMobileCryptoProvider } from "./provider";
import { runWasmArgon2 } from "./wasm-argon2-bridge";

export const mobileCryptoProvider = createMobileCryptoProvider({
  randomBytes: (length) => getRandomBytes(length),
  nativeArgon2: async (input) => {
    try {
      const fast = await runWasmArgon2(input);
      if (fast && fast.length === input.hashLength) {
        return fast;
      }
    } catch {
      // fall back to pure JS Argon2id if WebView WASM host fails
    }
    return argon2idAsync(input.password, input.salt, {
      t: input.iterations,
      m: input.memoryKiB,
      p: input.parallelism,
      dkLen: input.hashLength,
      version: 0x13,
    });
  },
});

export const mobileCryptoEngine = createCryptoEngine(mobileCryptoProvider);
