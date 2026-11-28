import { getRandomBytes } from "expo-crypto";
import { createCryptoEngine } from "../../../../src/core/crypto/engine";
import { createMobileCryptoProvider } from "./provider";

export const mobileCryptoProvider = createMobileCryptoProvider({
  randomBytes: (length) => getRandomBytes(length),
});

export const mobileCryptoEngine = createCryptoEngine(mobileCryptoProvider);
