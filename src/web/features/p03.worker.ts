import { runP03Checks } from "./p03-checks";
import { startSchema, type WorkerMessage } from "./p03-messages";

function send(message: WorkerMessage) {
  globalThis.postMessage(message);
}

globalThis.onmessage = async (event: MessageEvent<unknown>) => {
  try {
    const { token } = startSchema.parse(event.data);
    const report = await runP03Checks(token, (checks) =>
      send({ kind: "progress", checks }),
    );
    send({ kind: "complete", report });
  } catch {
    send({ kind: "error", message: "后台测试无法完成，请重新运行。" });
  }
};
