import { argon2id } from "hash-wasm";
import { asArrayBuffer, decodeBase64Url, encodeUtf8 } from "./encoding";
import {
  defaultKdfParameters,
  type KdfParameters,
  kdfParametersSchema,
} from "./protocol";

export async function deriveWrappingKey(
  passphrase: string,
  salt: Uint8Array,
  purpose: "master" | "recovery" | "backup",
  scope: string,
  parameters: KdfParameters = defaultKdfParameters,
): Promise<CryptoKey> {
  const kdf = kdfParametersSchema.parse(parameters);
  if (salt.length !== 16) throw new TypeError("KDF salt must be 16 bytes.");
  const password = encodeUtf8(passphrase);
  if (password.length === 0 || password.length > 4096)
    throw new TypeError("Passphrase must contain 1 to 4096 UTF-8 bytes.");

  const argonKey = await argon2id({
    password,
    salt,
    iterations: kdf.iterations,
    parallelism: kdf.parallelism,
    memorySize: kdf.memoryKiB,
    hashLength: kdf.outputBytes,
    outputType: "binary",
  });
  const material = await crypto.subtle.importKey(
    "raw",
    asArrayBuffer(argonKey),
    "HKDF",
    false,
    ["deriveKey"],
  );
  const info = encodeUtf8(`keyora:v1:${purpose}:${scope}`);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: asArrayBuffer(salt),
      info: asArrayBuffer(info),
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export function decodeKeyMaterial(encoded: string): Uint8Array {
  return decodeBase64Url(encoded);
}
