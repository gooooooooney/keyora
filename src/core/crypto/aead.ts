export const NONCE_BYTES = 12;
export const TAG_BITS = 128;

export async function encryptAesGcm(
  key: CryptoKey,
  plaintext: Uint8Array,
  nonce: Uint8Array,
  associatedData: Uint8Array,
): Promise<Uint8Array> {
  if (nonce.length !== NONCE_BYTES)
    throw new TypeError("AES-GCM nonce must be 12 bytes.");
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: asArrayBuffer(nonce),
      additionalData: asArrayBuffer(associatedData),
      tagLength: TAG_BITS,
    },
    key,
    asArrayBuffer(plaintext),
  );
  return new Uint8Array(ciphertext);
}

export async function decryptAesGcm(
  key: CryptoKey,
  ciphertext: Uint8Array,
  nonce: Uint8Array,
  associatedData: Uint8Array,
): Promise<Uint8Array> {
  if (nonce.length !== NONCE_BYTES)
    throw new TypeError("AES-GCM nonce must be 12 bytes.");
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: asArrayBuffer(nonce),
      additionalData: asArrayBuffer(associatedData),
      tagLength: TAG_BITS,
    },
    key,
    asArrayBuffer(ciphertext),
  );
  return new Uint8Array(plaintext);
}

export function randomBytes(length: number): Uint8Array {
  if (!Number.isSafeInteger(length) || length <= 0 || length > 1024 * 1024)
    throw new RangeError("Random byte length is out of bounds.");
  return crypto.getRandomValues(new Uint8Array(length));
}

import { asArrayBuffer } from "./encoding";
