import { afterEach, expect, it, vi } from "vitest";
import type { VaultTask } from "../../../src/contracts/vault-worker";
import {
  createVaultBridge,
  VaultBridgeClosed,
} from "../../../src/web/session/vault-bridge";

function port() {
  let receive: (value: unknown) => void = () => {};
  let failed: () => void = () => {};
  const sent: { id: string; task: VaultTask }[] = [];
  const detach = vi.fn();
  const terminate = vi.fn();
  return {
    sent,
    detach,
    terminate,
    send(value: { id: string; task: VaultTask }) {
      sent.push(value);
    },
    listen(reply: (value: unknown) => void, failure: () => void) {
      receive = reply;
      failed = failure;
      return detach;
    },
    reply(value: unknown) {
      receive(value);
    },
    fail() {
      failed();
    },
  };
}
afterEach(() => vi.useRealTimers());

it("resolves only the matching validated response", async () => {
  const worker = port();
  const bridge = createVaultBridge(worker);
  const pending = bridge.run({
    kind: "inspect",
    accountEmail: "member@example.com",
  });
  worker.reply({
    kind: "result",
    id: crypto.randomUUID(),
    view: { kind: "absent" },
  });
  const id = worker.sent[0]?.id;
  worker.reply({ kind: "result", id, view: { kind: "locked" } });
  expect(await pending).toEqual({
    kind: "result",
    id,
    view: { kind: "locked" },
  });
  bridge.close();
});
it("rejects all pending operations and ignores already queued responses after lock", async () => {
  const worker = port();
  const bridge = createVaultBridge(worker);
  const first = expect(
    bridge.run({ kind: "inspect", accountEmail: "member@example.com" }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
  const second = expect(
    bridge.run({
      kind: "refresh",
      cleanup: false,
      accountEmail: "member@example.com",
    }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
  bridge.close();
  worker.reply({
    kind: "result",
    id: worker.sent[0]?.id,
    view: { kind: "absent" },
  });
  await Promise.all([first, second]);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(worker.detach).toHaveBeenCalledTimes(1);
  await expect(
    bridge.run({ kind: "inspect", accountEmail: "member@example.com" }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
});
it("fails closed for malformed replies and startup message failure", async () => {
  const worker = port();
  const bridge = createVaultBridge(worker);
  const rejection = expect(
    bridge.run({ kind: "inspect", accountEmail: "member@example.com" }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
  worker.reply({
    kind: "result",
    id: worker.sent[0]?.id,
    view: { kind: "open", key: "forbidden" },
  });
  await rejection;
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  const failedWorker = port();
  failedWorker.send = () => {
    throw new Error("startup failure");
  };
  const failedBridge = createVaultBridge(failedWorker);
  await expect(
    failedBridge.run({ kind: "inspect", accountEmail: "member@example.com" }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
  expect(failedWorker.terminate).toHaveBeenCalledTimes(1);
});
it("closes an unresponsive worker and every pending promise at the RPC deadline", async () => {
  vi.useFakeTimers();
  const worker = port();
  const bridge = createVaultBridge(worker);
  const rejection = expect(
    bridge.run({ kind: "inspect", accountEmail: "member@example.com" }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
  await vi.advanceTimersByTimeAsync(180000);
  await rejection;
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});
it("rejects pending work when the Worker emits a native failure", async () => {
  const worker = port();
  const bridge = createVaultBridge(worker);
  const rejection = expect(
    bridge.run({ kind: "inspect", accountEmail: "member@example.com" }),
  ).rejects.toBeInstanceOf(VaultBridgeClosed);
  worker.fail();
  await rejection;
  expect(worker.terminate).toHaveBeenCalledTimes(1);
});

it("rejects invalid task input without destroying the live Worker or leaving an RPC pending", async () => {
  const worker = port();
  const bridge = createVaultBridge(worker);
  await expect(
    bridge.run({ kind: "prepare-setup", masterPassword: "short" }),
  ).rejects.toMatchObject({ message: "请检查名称、密码和文件夹后重试。" });
  expect(worker.sent).toEqual([]);
  expect(worker.terminate).not.toHaveBeenCalled();
  const result = bridge.run({
    kind: "inspect",
    accountEmail: "member@example.com",
  });
  worker.reply({
    kind: "result",
    id: worker.sent[0]?.id,
    view: { kind: "locked" },
  });
  expect(await result).toMatchObject({
    kind: "result",
    view: { kind: "locked" },
  });
  bridge.close();
});
