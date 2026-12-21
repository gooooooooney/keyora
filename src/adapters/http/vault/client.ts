import type { z } from "zod";
import {
  accountDeletedSchema,
  type deleteAccountSchema,
} from "../../../contracts/account-deletion";
import { p03RestoreSchema } from "../../../contracts/p03";
import {
  restoreChunkResultSchema,
  type restoreChunkSchema,
  type restoreCommitSchema,
  restoreFrozenSchema,
} from "../../../contracts/restore";
import {
  accountVaultSchema,
  batchResultSchema,
  type CreateVault,
  committedRequestSchema,
  type ObjectBatch,
  type RotateVaultKeys,
  restoreResultSchema,
  vaultCreatedSchema,
  vaultKeysRotatedSchema,
} from "../../../contracts/vault";
import type { GenerationId } from "../../../core/crypto/protocol";

export class VaultHttpError extends Error {
  constructor(
    readonly kind:
      | "conflict"
      | "capacity"
      | "expired"
      | "unknown"
      | "unavailable"
      | "invalid",
    message: string,
  ) {
    super(message);
  }
}
export type VaultTransportOptions = {
  request?: typeof fetch;
  baseUrl?: string;
  credentials?: RequestCredentials;
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
};
/** 单次读取的可选网络参数：短超时与禁用重试供离线快速路径使用。 */
export type VaultReadOptions = {
  timeoutMs?: number;
  retry?: boolean;
};
export type VaultTransport = ReturnType<typeof createVaultTransport>;
export function createVaultTransport(
  input: typeof fetch | VaultTransportOptions = fetch,
) {
  const options: VaultTransportOptions =
    typeof input === "function" ? { request: input } : input;
  const request = options.request ?? fetch;
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const credentials = options.credentials ?? "same-origin";

  async function readOnce(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
    base = "/api/v1/vault",
    readOptions: VaultReadOptions = {},
  ) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(
      () => {
        timedOut = true;
        controller.abort();
      },
      Math.max(0, readOptions.timeoutMs ?? 15000),
    );
    try {
      const extraHeaders = options.getHeaders ? await options.getHeaders() : {};
      const response = await request(`${baseUrl}${base}${path}`, {
        method,
        credentials,
        cache: "no-store",
        signal: controller.signal,
        headers: {
          ...extraHeaders,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (response.ok)
        return { status: response.status, value: await response.json() };
      if (response.status === 404 && !body) return { status: 404, value: null };
      if (response.status === 401)
        throw new VaultHttpError("expired", "登录已失效，请重新登录。");
      if (response.status === 409)
        throw new VaultHttpError(
          "conflict",
          "密码库已有更新，请核对当前版本。",
        );
      if (response.status === 413)
        throw new VaultHttpError(
          "capacity",
          "密码库或本次修改超过容量限制，请减少内容后重试。",
        );
      if ((path === "/keys" || path === "/account") && response.status === 403)
        throw new VaultHttpError("invalid", "请核对当前账户的登录密码。");
      if ((path === "/keys" || path === "/account") && response.status === 429)
        throw new VaultHttpError("invalid", "尝试次数过多，请稍后再试。");
      if (body && response.status >= 400 && response.status < 500)
        throw new VaultHttpError(
          "invalid",
          "本次修改未被接受，请检查内容后重试。",
        );
      throw new VaultHttpError(
        body && response.status >= 500 ? "unknown" : "unavailable",
        body && response.status >= 500
          ? "保存结果尚未确认，请检查结果或重试原请求。"
          : "暂时无法读取密码库，请稍后重试。",
      );
    } catch (error) {
      if (error instanceof VaultHttpError) throw error;
      throw Object.assign(
        new VaultHttpError(
          body ? "unknown" : "unavailable",
          body
            ? "连接中断，保存结果尚未确认。请检查结果或重试原请求。"
            : "连接中断，请联网后重新读取密码库。",
        ),
        { retryable: !timedOut && method === "GET" && !body },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function read(
    path: string,
    body?: object,
    method = body ? "POST" : "GET",
    base = "/api/v1/vault",
    readOptions: VaultReadOptions = {},
  ) {
    try {
      return await readOnce(path, body, method, base, readOptions);
    } catch (error) {
      if (
        readOptions.retry !== false &&
        error instanceof VaultHttpError &&
        (error as VaultHttpError & { retryable?: boolean }).retryable
      ) {
        return await readOnce(path, body, method, base, readOptions);
      }
      throw error;
    }
  }
  return {
    async deleteAccount(command: z.infer<typeof deleteAccountSchema>) {
      return accountDeletedSchema.parse(
        (await read("/account", command, "DELETE", "/api/v1")).value,
      );
    },
    async rotateKeys(command: RotateVaultKeys, accountPassword: string) {
      return vaultKeysRotatedSchema.parse(
        (await read("/keys", { accountPassword, command }, "PUT")).value,
      );
    },
    restore: {
      async start(generationId: GenerationId) {
        return p03RestoreSchema.parse(
          (await read("/restores", { generationId })).value,
        );
      },
      async upload(
        generationId: GenerationId,
        chunk: z.infer<typeof restoreChunkSchema>,
      ) {
        return restoreChunkResultSchema.parse(
          (await read(`/restores/${generationId}/chunks`, chunk)).value,
        );
      },
      async freeze(generationId: GenerationId) {
        return restoreFrozenSchema.parse(
          (await read(`/restores/${generationId}/freeze`, {})).value,
        );
      },
      async commit(
        generationId: GenerationId,
        command: z.infer<typeof restoreCommitSchema>,
      ) {
        return restoreResultSchema.parse(
          (await read(`/restores/${generationId}/commit`, command)).value,
        );
      },
    },
    async snapshot(options?: VaultReadOptions) {
      return accountVaultSchema
        .nullable()
        .parse(
          (await read("", undefined, "GET", "/api/v1/vault", options)).value,
        );
    },
    async create(command: CreateVault) {
      return vaultCreatedSchema.parse((await read("", command)).value);
    },
    async batch(command: ObjectBatch) {
      return batchResultSchema.parse((await read("/batches", command)).value);
    },
    async receipt(requestId: string) {
      const response = await read(`/requests/${requestId}`);
      return response.status === 404
        ? null
        : committedRequestSchema.parse(response.value);
    },
  };
}
