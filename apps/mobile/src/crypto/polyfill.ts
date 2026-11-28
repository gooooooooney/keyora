import * as ExpoCrypto from "expo-crypto";

type UuidString = `${string}-${string}-${string}-${string}-${string}`;

const globalScope = globalThis as unknown as {
  crypto?: Partial<Crypto>;
};

if (!globalScope.crypto) {
  globalScope.crypto = {};
}
if (typeof globalScope.crypto.getRandomValues !== "function") {
  globalScope.crypto.getRandomValues = <T extends ArrayBufferView>(
    array: T,
  ): T =>
    ExpoCrypto.getRandomValues(array as unknown as Uint8Array) as unknown as T;
}
if (typeof globalScope.crypto.randomUUID !== "function") {
  globalScope.crypto.randomUUID = () => ExpoCrypto.randomUUID() as UuidString;
}
