import { decodeBase64Url, encodeBase64Url } from "@keyora/core/crypto/encoding";
import type { CryptoProvider } from "@keyora/core/crypto/engine";

type Argon2Input = Parameters<CryptoProvider["argon2id"]>[0];

type PendingRequest = {
  resolve: (bytes: Uint8Array) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type Dispatcher = (payloadJson: string) => void;

let dispatcher: Dispatcher | null = null;
let ready = false;
let readyWaiters: Array<() => void> = [];
let nextId = 0;
const pending = new Map<number, PendingRequest>();

export function registerWasmArgon2Dispatcher(fn: Dispatcher | null): void {
  dispatcher = fn;
  if (!fn) {
    ready = false;
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error("WASM Argon2 worker unmounted."));
      pending.delete(id);
    }
  }
}

export function handleWasmArgon2Message(raw: string): void {
  let msg: {
    type?: string;
    id?: number;
    ok?: boolean;
    result?: string;
    error?: string;
  };
  try {
    msg = JSON.parse(raw) as typeof msg;
  } catch {
    return;
  }
  if (msg.type === "ready") {
    ready = true;
    const waiters = readyWaiters;
    readyWaiters = [];
    for (const wake of waiters) wake();
    return;
  }
  if (typeof msg.id !== "number") return;
  const entry = pending.get(msg.id);
  if (!entry) return;
  pending.delete(msg.id);
  clearTimeout(entry.timer);
  if (msg.ok && typeof msg.result === "string") {
    try {
      entry.resolve(decodeBase64Url(msg.result));
    } catch (error) {
      entry.reject(
        error instanceof Error ? error : new Error("Invalid WASM output."),
      );
    }
  } else {
    entry.reject(new Error(msg.error ?? "WASM Argon2 failed."));
  }
}

async function waitUntilReady(timeoutMs: number): Promise<boolean> {
  if (ready && dispatcher) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      readyWaiters = readyWaiters.filter((fn) => fn !== onReady);
      resolve(ready && dispatcher !== null);
    }, timeoutMs);
    const onReady = () => {
      clearTimeout(timer);
      resolve(dispatcher !== null);
    };
    readyWaiters.push(onReady);
  });
}

/**
 * Runs Argon2id inside the offline WKWebView/WebView WASM JIT engine.
 * Returns null if the WebView worker is unavailable so caller can fall back.
 */
export async function runWasmArgon2(
  input: Argon2Input,
): Promise<Uint8Array | null> {
  const isReady = await waitUntilReady(3_000);
  if (!isReady || !dispatcher) return null;

  const id = ++nextId;
  const payload = JSON.stringify({
    id,
    password: encodeBase64Url(input.password),
    salt: encodeBase64Url(input.salt),
    iterations: input.iterations,
    parallelism: input.parallelism,
    memoryKiB: input.memoryKiB,
    hashLength: input.hashLength,
  });

  return new Promise<Uint8Array>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("WASM Argon2 timed out."));
    }, 30_000);
    pending.set(id, { resolve, reject, timer });
    try {
      dispatcher?.(payload);
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(
        error instanceof Error ? error : new Error("WASM dispatch failed."),
      );
    }
  });
}
