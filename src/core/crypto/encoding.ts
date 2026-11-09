const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function encodeUtf8(value: string): Uint8Array {
  const bytes = encoder.encode(value);
  if (decoder.decode(bytes) !== value)
    throw new TypeError("Text must contain valid Unicode scalar values.");
  return bytes;
}

export function decodeUtf8(value: Uint8Array): string {
  return decoder.decode(value);
}

export function asArrayBuffer(value: Uint8Array): ArrayBuffer {
  return value.slice().buffer;
}

export function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < value.length; offset += 0x8000) {
    binary += String.fromCharCode(...value.subarray(offset, offset + 0x8000));
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(value))
    throw new TypeError("Invalid base64url encoding.");
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (encodeBase64Url(bytes) !== value)
    throw new TypeError("Non-canonical base64url encoding.");
  return bytes;
}
