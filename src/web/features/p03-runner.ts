import {
  type P03Check,
  type P03Report,
  workerMessageSchema,
} from "./p03-messages";

export function runP03Worker(
  token: string,
  onChange: (checks: P03Check[]) => void,
  signal: AbortSignal,
): Promise<P03Report> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("测试已取消", "AbortError"));
      return;
    }
    const worker = new Worker(new URL("./p03.worker.ts", import.meta.url), {
      type: "module",
    });
    const cleanup = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    };
    const fail = (error: Error) => {
      cleanup();
      reject(error);
    };
    const abort = () =>
      fail(
        new DOMException(
          "测试已取消。已提交的虚构数据不会撤销，可重新运行。",
          "AbortError",
        ),
      );
    const timeout = setTimeout(
      () => fail(new Error("后台测试超时，请重新运行。")),
      180_000,
    );
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = (event) => {
      event.preventDefault();
      fail(new Error("后台计算启动或运行失败，请重新运行。"));
    };
    worker.onmessageerror = () =>
      fail(new Error("无法读取后台测试结果，请重新运行。"));
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const parsed = workerMessageSchema.safeParse(event.data);
      if (!parsed.success) {
        fail(new Error("后台测试结果格式无效。"));
        return;
      }
      const message = parsed.data;
      switch (message.kind) {
        case "progress":
          onChange(message.checks);
          break;
        case "complete":
          cleanup();
          resolve(message.report);
          break;
        case "error":
          fail(new Error(message.message));
          break;
      }
    };
    try {
      worker.postMessage({ token });
    } catch {
      fail(new Error("无法启动后台测试。"));
    }
  });
}
