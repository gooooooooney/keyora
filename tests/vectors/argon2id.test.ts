import { readFileSync } from "node:fs";
import { argon2id } from "hash-wasm";
import { describe, expect, it } from "vitest";

const vectors = JSON.parse(
  readFileSync(new URL("./crypto-v1.json", import.meta.url), "utf8"),
) as {
  argon2id: {
    passwordHex: string;
    saltHex: string;
    memoryKiB: number;
    iterations: number;
    parallelism: number;
    outputBytes: number;
    outputHex: string;
  };
};

function fromHex(value: string) {
  return Uint8Array.from(value.match(/.{2}/g) ?? [], (byte) =>
    Number.parseInt(byte, 16),
  );
}

describe("Argon2id implementation vector", () => {
  it("matches the independently checked version 0x13 fixture", async () => {
    const vector = vectors.argon2id;
    const output = await argon2id({
      password: fromHex(vector.passwordHex),
      salt: fromHex(vector.saltHex),
      iterations: vector.iterations,
      parallelism: vector.parallelism,
      memorySize: vector.memoryKiB,
      hashLength: vector.outputBytes,
      outputType: "hex",
    });
    expect(output).toBe(vector.outputHex);
  });
});
