import { createVaultTransport } from "../../adapters/http/vault/client";
import { vaultRequestSchema } from "../../contracts/vault-worker";
import { createVaultRuntime } from "./vault-runtime";

const runtime = createVaultRuntime(createVaultTransport());
globalThis.addEventListener("message", (event: MessageEvent<unknown>) => {
  const input = vaultRequestSchema.safeParse(event.data);
  if (!input.success) return;
  void runtime
    .execute(input.data.id, input.data.task)
    .then((reply) => globalThis.postMessage(reply));
});
