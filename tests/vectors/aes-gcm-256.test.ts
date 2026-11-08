import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decryptAesGcm, encryptAesGcm } from "../../src/core/crypto/aead";

function hex(value: string) {
  return Uint8Array.from(value.match(/.{2}/g) ?? [], (byte) =>
    Number.parseInt(byte, 16),
  );
}

describe("NIST AES-256-GCM vector", () => {
  it("reproduces the empty-plaintext known-answer tag", async () => {
    const vectors = JSON.parse(
      readFileSync(new URL("./crypto-v1.json", import.meta.url), "utf8"),
    ) as {
      aes256Gcm: {
        keyHex: string;
        nonceHex: string;
        associatedDataHex: string;
        plaintextHex: string;
        ciphertextAndTagHex: string;
      };
    };
    const vector = vectors.aes256Gcm;
    const key = await crypto.subtle.importKey(
      "raw",
      hex(vector.keyHex).buffer,
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
    const nonce = hex(vector.nonceHex);
    const associatedData = hex(vector.associatedDataHex);
    const plaintext = hex(vector.plaintextHex);
    const ciphertext = await encryptAesGcm(
      key,
      plaintext,
      nonce,
      associatedData,
    );
    expect(
      Array.from(ciphertext, (byte) => byte.toString(16).padStart(2, "0")).join(
        "",
      ),
    ).toBe(vector.ciphertextAndTagHex);
    expect(
      await decryptAesGcm(
        key,
        hex(vector.ciphertextAndTagHex),
        nonce,
        associatedData,
      ),
    ).toEqual(plaintext);
  });
});
