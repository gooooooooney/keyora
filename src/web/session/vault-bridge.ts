import {
  type VaultReply,
  type VaultTask,
  vaultReplySchema,
  vaultTaskSchema,
} from "../../contracts/vault-worker";

type Port = {
  send(value: { id: string; task: VaultTask }): void;
  listen(reply: (value: unknown) => void, failed: () => void): () => void;
  terminate(): void;
};
export function browserVaultPort(): Port {
  const worker = new Worker(new URL("./vault.worker.ts", import.meta.url), {
    type: "module",
  });
  return {
    send: (value) => worker.postMessage(value),
    listen(reply, failed) {
      const receive = (event: MessageEvent<unknown>) => reply(event.data);
      worker.addEventListener("message", receive);
      worker.addEventListener("error", failed);
      worker.addEventListener("messageerror", failed);
      return () => {
        worker.removeEventListener("message", receive);
        worker.removeEventListener("error", failed);
        worker.removeEventListener("messageerror", failed);
      };
    },
    terminate: () => worker.terminate(),
  };
}
export class VaultBridgeClosed extends Error {}
export class VaultTaskInvalid extends Error {}
export function createVaultBridge(port: Port = browserVaultPort()) {
  let active = true;
  const pending = new Map<
    string,
    {
      resolve: (value: VaultReply) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  function close() {
    if (!active) return;
    active = false;
    detach();
    port.terminate();
    for (const task of pending.values()) {
      clearTimeout(task.timer);
      task.reject(new VaultBridgeClosed("密码库已锁定。"));
    }
    pending.clear();
  }
  const detach = port.listen((value) => {
    if (!active) return;
    const parsed = vaultReplySchema.safeParse(value);
    if (!parsed.success) {
      close();
      return;
    }
    const task = pending.get(parsed.data.id);
    if (!task) return;
    pending.delete(parsed.data.id);
    clearTimeout(task.timer);
    task.resolve(parsed.data);
  }, close);
  return {
    run(task: VaultTask): Promise<VaultReply> {
      if (!active)
        return Promise.reject(new VaultBridgeClosed("密码库已锁定。"));
      const parsed = vaultTaskSchema.safeParse(task);
      if (!parsed.success)
        return Promise.reject(
          new VaultTaskInvalid("请检查名称、密码和文件夹后重试。"),
        );
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(close, 180000);
        pending.set(id, { resolve, reject, timer });
        try {
          port.send({ id, task: parsed.data });
        } catch {
          close();
        }
      });
    },
    close,
  };
}
export type VaultBridge = ReturnType<typeof createVaultBridge>;
