import {
  createVaultTransport,
  VaultHttpError,
  type VaultReadOptions,
} from "@keyora/adapters/http/vault/client";
import {
  type AccountVault,
  type CommittedRequest,
  type CreateVault,
  createVaultSchema,
  type ObjectBatch,
  type ObjectBatchChange,
  objectBatchSchema,
  VAULT_LIMITS,
} from "@keyora/contracts/vault";
import type { VaultIntent, VaultView } from "@keyora/contracts/vault-worker";
import {
  decodeUtf8,
  encodeBase64Url,
  encodeUtf8,
} from "@keyora/core/crypto/encoding";
import type { CryptoEngine } from "@keyora/core/crypto/engine";
import { vaultIdSchema } from "@keyora/core/crypto/protocol";
import {
  folderSchema,
  RETENTION_MS,
  recordSchema,
  type VaultData,
  vaultDataSchema,
} from "@keyora/core/domain/vault";
import { DraftConflict, planVaultIntent } from "@keyora/core/sync/plan";
import type {
  CachedVaultSnapshot,
  SnapshotCache,
} from "@keyora/core/vault/snapshot-cache";

type PendingWrite =
  | { kind: "create"; command: CreateVault }
  | { kind: "batch"; command: ObjectBatch };

export type MobileVaultErrorCode =
  | "invalid"
  | "locked"
  | "conflict"
  | "capacity"
  | "expired"
  | "unavailable"
  | "integrity"
  | "unknown";

export class MobileVaultError extends Error {
  constructor(
    readonly code: MobileVaultErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function createMobileVaultService(options: {
  baseUrl: string;
  getToken: () => string | null;
  crypto: CryptoEngine;
  request?: typeof fetch;
  clock?: () => number;
  /** 本机密文快照缓存；离线解锁回退使用，纯逻辑与 Web 共用。 */
  cache?: SnapshotCache | null;
}) {
  const clock = options.clock ?? Date.now;
  const cache = options.cache ?? null;
  const transport = createVaultTransport({
    baseUrl: options.baseUrl,
    request: options.request,
    credentials: "omit",
    getHeaders: () => {
      const token = options.getToken();
      return {
        "x-keyora-client": "mobile",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      };
    },
  });

  let key: Uint8Array | null = null;
  let snapshot: AccountVault | null | undefined;
  let data: VaultData | null = null;
  let recoveryKey = "";
  let prepared: CreateVault | null = null;
  let pending: PendingWrite | null = null;
  let epoch = 0;
  let accountEmail = "";
  let offlineSavedAt: number | null = null;

  function assertEpoch(currentEpoch: number) {
    if (epoch !== currentEpoch) {
      throw new MobileVaultError("locked", "密码库已锁定。");
    }
  }

  /**
   * 读取服务器快照。仅在全新解锁/检视路径（allowOffline=true）才回退到
   * 本机密文缓存；load() 的重载路径（保存确认、主密码复核等）不做回退，
   * 避免把刚提交的修改显示回旧快照或误标离线状态。
   *
   * 离线/弱网快速路径（与 Web 端对称）：preferCache 或已处于离线展示时
   * 直接读本机缓存返回（0ms 网络等待）；普通在线路径在本地确有缓存时
   * 改用 3 秒短超时快速探测服务器，超时或断网立即回退刚读出的缓存。
   */
  async function fetchSnapshot(
    allowOffline: boolean,
    options?: { preferCache?: boolean } & VaultReadOptions,
  ) {
    const email = accountEmail;
    const store = allowOffline ? cache : null;
    let cached: CachedVaultSnapshot | null = null;
    if (store && email) {
      cached = await store.read(email).catch(() => null);
      const localFirst = options?.preferCache === true;
      if (cached && localFirst) {
        offlineSavedAt = cached.savedAt;
        return cached.snapshot;
      }
    }
    const readOptions: VaultReadOptions | undefined =
      options?.timeoutMs !== undefined || options?.retry !== undefined
        ? { timeoutMs: options.timeoutMs, retry: options.retry }
        : store && email && cached
          ? { timeoutMs: 3000, retry: false }
          : undefined;
    try {
      const next = await transport.snapshot(readOptions);
      offlineSavedAt = null;
      if (email && cache) {
        if (next) void cache.write(email, next);
        else void cache.clear(email);
      }
      return next;
    } catch (error) {
      const offline =
        error instanceof VaultHttpError && error.kind === "unavailable";
      if (store && email && offline && cached) {
        offlineSavedAt = cached.savedAt;
        return cached.snapshot;
      }
      throw error;
    }
  }

  function clearSecrets() {
    epoch += 1;
    key?.fill(0);
    key = null;
    data = null;
    recoveryKey = "";
    prepared = null;
    pending = null;
  }

  function view(): VaultView {
    if (recoveryKey) {
      return {
        kind: "recovery",
        recoveryKey,
        write: pending ? "unknown" : "idle",
      };
    }
    if (data && snapshot && key) {
      return {
        kind: "open",
        data,
        vaultId: snapshot.vaultId,
        generationId: snapshot.generationId,
        keyRevision: snapshot.keyRevision,
        vaultRevision: snapshot.vaultRevision,
        objectRevisions: snapshot.objects.map((object) => ({
          id: object.objectId,
          kind: object.kind,
          revision: object.revision,
        })),
        write: pending ? "unknown" : "idle",
      };
    }
    return { kind: snapshot === null ? "absent" : "locked" };
  }

  async function decode(
    next: AccountVault,
    activeEpoch: number,
  ): Promise<VaultData> {
    if (!key) throw new MobileVaultError("locked", "请先解锁密码库。");
    const libraryKey = key;
    const decoded: Array<
      | { kind: "record"; value: ReturnType<typeof recordSchema.parse> }
      | { kind: "folder"; value: ReturnType<typeof folderSchema.parse> }
    > = [];
    for (let index = 0; index < next.objects.length; index += 1) {
      const object = next.objects[index];
      if (!object) continue;
      if (index > 0 && index % 20 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        assertEpoch(activeEpoch);
      }
      const rawText = decodeUtf8(
        await options.crypto.decryptObject(libraryKey, object),
      );
      assertEpoch(activeEpoch);
      const value: unknown = JSON.parse(rawText);
      if (object.kind === "record") {
        const record = recordSchema.strict().parse(value);
        if (
          record.id !== object.objectId ||
          record.revision !== object.revision
        ) {
          throw new Error("Invalid record identity.");
        }
        const metadata = next.trash.find(
          (item) => item.objectId === object.objectId,
        );
        if (
          record.deletedAt === null
            ? Boolean(metadata)
            : !metadata ||
              metadata.deletedAt !== record.deletedAt ||
              metadata.purgeAt !== record.deletedAt + RETENTION_MS
        ) {
          throw new Error("Invalid trash state.");
        }
        decoded.push({ kind: "record", value: record });
      } else {
        const folder = folderSchema.strict().parse(value);
        if (folder.id !== object.objectId) {
          throw new Error("Invalid folder identity.");
        }
        decoded.push({ kind: "folder", value: folder });
      }
    }
    assertEpoch(activeEpoch);
    if (new Set(decoded.map((item) => item.value.id)).size !== decoded.length) {
      throw new Error("Duplicate object identity.");
    }
    return vaultDataSchema.parse({
      records: decoded.flatMap((item) =>
        item.kind === "record" ? [item.value] : [],
      ),
      folders: decoded.flatMap((item) =>
        item.kind === "folder" ? [item.value] : [],
      ),
    });
  }

  async function load(activeEpoch: number, readOptions?: VaultReadOptions) {
    const next = await fetchSnapshot(false, readOptions);
    assertEpoch(activeEpoch);
    if (!next) {
      clearSecrets();
      snapshot = null;
      return;
    }
    if (
      snapshot &&
      (next.vaultId !== snapshot.vaultId ||
        next.keyRevision !== snapshot.keyRevision ||
        next.generationId !== snapshot.generationId)
    ) {
      clearSecrets();
      snapshot = next;
      throw new MobileVaultError(
        "locked",
        "密码库整体内容或密钥已更新，请重新解锁。",
      );
    }
    const decoded = await decode(next, activeEpoch);
    assertEpoch(activeEpoch);
    snapshot = next;
    data = decoded;
  }

  function verifyResult(result: CommittedRequest, job: PendingWrite) {
    if (
      result.requestId !== job.command.requestId ||
      result.generationId !== job.command.generationId
    ) {
      throw new MobileVaultError(
        "integrity",
        "保存回执与请求不一致，请重新解锁。",
      );
    }
    if (job.kind === "create") {
      if (
        !("kind" in result) ||
        result.kind !== "vault-created" ||
        result.vaultId !== job.command.vaultId
      ) {
        throw new MobileVaultError("integrity", "建库回执不一致，请重新解锁。");
      }
    } else if (
      !("kind" in result) ||
      result.kind !== "batch-committed" ||
      result.vaultRevision !== job.command.expectedVaultRevision + 1 ||
      result.changedCount !== job.command.changes.length
    ) {
      throw new MobileVaultError("integrity", "保存回执不一致，请重新解锁。");
    }
  }

  async function dispatch(job: PendingWrite, activeEpoch: number) {
    pending = job;
    try {
      const result =
        job.kind === "create"
          ? await transport.create(job.command)
          : await transport.batch(job.command);
      assertEpoch(activeEpoch);
      verifyResult(result, job);
      await load(activeEpoch);
      assertEpoch(activeEpoch);
      pending = null;
      prepared = null;
      recoveryKey = "";
    } catch (error) {
      assertEpoch(activeEpoch);
      if (error instanceof VaultHttpError) {
        if (error.kind === "conflict") {
          pending = null;
          if (job.kind === "create") {
            clearSecrets();
            snapshot = await transport.snapshot();
          } else {
            await load(activeEpoch);
          }
          throw new MobileVaultError(
            "conflict",
            "云端数据已有更新，已自动刷新，请核对后再保存。",
          );
        }
        if (error.kind === "expired") {
          clearSecrets();
          throw new MobileVaultError("expired", error.message);
        }
        if (error.kind === "unknown") {
          throw new MobileVaultError("unknown", error.message);
        }
        pending = null;
        throw new MobileVaultError(error.kind, error.message);
      }
      if (error instanceof MobileVaultError) throw error;
      pending = null;
      throw new MobileVaultError("unavailable", "网络请求失败，请稍后重试。");
    }
  }

  return {
    view,

    /** 绑定缓存归属账号；登录、会话恢复时设置，退出时清空。 */
    setAccountEmail(email: string | null) {
      accountEmail = email ?? "";
      if (!accountEmail) offlineSavedAt = null;
    },

    /** 当前视图是否来自本机离线快照及其拉取时间。 */
    snapshotStatus(): { offlineSavedAt: number | null } {
      return { offlineSavedAt };
    },

    exportActiveVaultKey(): {
      vaultKey: Uint8Array;
      vaultId: string;
      keyRevision: number;
      generationId: string;
    } | null {
      if (!key || !snapshot) return null;
      return {
        vaultKey: new Uint8Array(key),
        vaultId: snapshot.vaultId,
        keyRevision: snapshot.keyRevision,
        generationId: snapshot.generationId,
      };
    },

    lock() {
      clearSecrets();
      return view();
    },

    async inspect(options?: { preferCache?: boolean }): Promise<VaultView> {
      const activeEpoch = epoch;
      try {
        snapshot = await fetchSnapshot(true, options);
        assertEpoch(activeEpoch);
        return view();
      } catch (error) {
        if (error instanceof VaultHttpError) {
          throw new MobileVaultError(error.kind, error.message);
        }
        throw error;
      }
    },

    async prepareSetup(masterPassword: string): Promise<VaultView> {
      if (masterPassword.length < 12 || masterPassword.length > 4096) {
        throw new MobileVaultError("invalid", "主密码长度须为 12 至 4096 位。");
      }
      const activeEpoch = epoch;
      const current = await transport.snapshot();
      assertEpoch(activeEpoch);
      if (current) {
        snapshot = current;
        throw new MobileVaultError(
          "conflict",
          "账户已存在密码库，请直接解锁。",
        );
      }
      snapshot = null;
      const vaultKey = options.crypto.randomBytes(32);
      const recoverySecret = encodeBase64Url(options.crypto.randomBytes(32));
      const vaultId = vaultIdSchema.parse(crypto.randomUUID());
      const [masterEnvelope, recoveryEnvelope] = await Promise.all([
        options.crypto.wrapVaultKey({
          passphrase: masterPassword,
          vaultKey,
          vaultId,
          keyRevision: 1,
          purpose: "master",
        }),
        options.crypto.wrapVaultKey({
          passphrase: recoverySecret,
          vaultKey,
          vaultId,
          keyRevision: 1,
          purpose: "recovery",
        }),
      ]);
      assertEpoch(activeEpoch);
      key?.fill(0);
      key = vaultKey;
      recoveryKey = recoverySecret;
      prepared = createVaultSchema.parse({
        requestId: crypto.randomUUID(),
        vaultId,
        generationId: crypto.randomUUID(),
        masterEnvelope,
        recoveryEnvelope,
      });
      return view();
    },

    async confirmSetup(recoverySuffix: string): Promise<VaultView> {
      if (!prepared || !recoveryKey) {
        throw new MobileVaultError("invalid", "请先设置主密码并生成恢复密钥。");
      }
      if (recoverySuffix.trim() !== recoveryKey.slice(-8)) {
        throw new MobileVaultError(
          "invalid",
          "恢复密钥后 8 位不匹配，请确认已妥善保存。",
        );
      }
      await dispatch({ kind: "create", command: prepared }, epoch);
      return view();
    },

    async unlock(
      masterPassword: string,
      { preferCache }: { preferCache?: boolean } = {},
    ): Promise<VaultView> {
      const activeEpoch = epoch;
      try {
        const next = await fetchSnapshot(true, {
          preferCache: preferCache ?? offlineSavedAt !== null,
        });
        assertEpoch(activeEpoch);
        if (!next) {
          clearSecrets();
          snapshot = null;
          return view();
        }
        let unlockedKey: Uint8Array;
        try {
          unlockedKey = await options.crypto.unwrapVaultKey(
            masterPassword,
            next.masterEnvelope,
          );
        } catch {
          throw new MobileVaultError("invalid", "主密码不正确，请重新输入。");
        }
        assertEpoch(activeEpoch);
        key?.fill(0);
        key = unlockedKey;
        try {
          const decoded = await decode(next, activeEpoch);
          assertEpoch(activeEpoch);
          snapshot = next;
          data = decoded;
          return view();
        } catch (decodeError) {
          clearSecrets();
          if (decodeError instanceof MobileVaultError) throw decodeError;
          throw new MobileVaultError(
            "integrity",
            "密码库密文校验失败，已停止解锁以保护数据。",
          );
        }
      } catch (error) {
        if (error instanceof MobileVaultError) throw error;
        if (error instanceof VaultHttpError) {
          if (error.kind === "expired") clearSecrets();
          throw new MobileVaultError(error.kind, error.message);
        }
        throw new MobileVaultError(
          "unavailable",
          "无法连接服务器，请稍后重试。",
        );
      }
    },

    async unlockWithVaultKey(
      input: {
        vaultKey: Uint8Array;
        vaultId: string;
        keyRevision: number;
        generationId: string;
      },
      options?: { preferCache?: boolean },
    ): Promise<VaultView> {
      const activeEpoch = epoch;
      try {
        const next = await fetchSnapshot(true, {
          preferCache: options?.preferCache ?? offlineSavedAt !== null,
        });
        assertEpoch(activeEpoch);
        if (!next) {
          clearSecrets();
          snapshot = null;
          return view();
        }
        if (
          next.vaultId !== input.vaultId ||
          next.keyRevision !== input.keyRevision ||
          next.generationId !== input.generationId
        ) {
          throw new MobileVaultError(
            "invalid",
            "密码库密钥或版本已在其他设备更新，请重新输入主密码解锁。",
          );
        }
        key?.fill(0);
        key = new Uint8Array(input.vaultKey);
        try {
          const decoded = await decode(next, activeEpoch);
          assertEpoch(activeEpoch);
          snapshot = next;
          data = decoded;
          return view();
        } catch (decodeError) {
          clearSecrets();
          if (decodeError instanceof MobileVaultError) throw decodeError;
          throw new MobileVaultError(
            "invalid",
            "快速解锁密钥无法解密当前密码库，请使用主密码重新解锁。",
          );
        }
      } catch (error) {
        if (error instanceof MobileVaultError) throw error;
        if (error instanceof VaultHttpError) {
          if (error.kind === "expired") clearSecrets();
          throw new MobileVaultError(error.kind, error.message);
        }
        throw new MobileVaultError(
          "unavailable",
          "无法连接服务器，请稍后重试。",
        );
      }
    },

    async refresh(readOptions?: VaultReadOptions): Promise<VaultView> {
      const activeEpoch = epoch;
      if (!key) throw new MobileVaultError("locked", "请先解锁密码库。");
      const effectiveOptions =
        readOptions ??
        (offlineSavedAt !== null
          ? { timeoutMs: 4000, retry: false }
          : undefined);
      try {
        await load(activeEpoch, effectiveOptions);
        return view();
      } catch (error) {
        // 已解锁时同步断网不锁定：保留当前明文，并标记为离线内容，
        // 让调用方与 UI 能准确区分“真正联网同步”和“本机内容”。
        if (
          error instanceof VaultHttpError &&
          error.kind === "unavailable" &&
          data
        ) {
          offlineSavedAt = offlineSavedAt ?? clock();
          return view();
        }
        if (error instanceof MobileVaultError) throw error;
        if (error instanceof VaultHttpError) {
          if (error.kind === "expired") clearSecrets();
          throw new MobileVaultError(error.kind, error.message);
        }
        throw new MobileVaultError("unavailable", "同步失败，请稍后重试。");
      }
    },

    async apply(intent: VaultIntent): Promise<VaultView> {
      const activeEpoch = epoch;
      if (offlineSavedAt) {
        throw new MobileVaultError(
          "unavailable",
          "当前显示的是离线快照，联网刷新后才能保存修改。",
        );
      }
      if (!key || !snapshot || !data) {
        throw new MobileVaultError("locked", "请先解锁密码库。");
      }
      if (pending) {
        throw new MobileVaultError(
          "unknown",
          "上一笔保存结果尚未确认，请先检查同步状态。",
        );
      }
      let planned: ReturnType<typeof planVaultIntent>;
      try {
        planned = planVaultIntent(data, snapshot, intent, clock());
      } catch (error) {
        if (error instanceof DraftConflict) {
          throw new MobileVaultError(
            "conflict",
            "数据版本已变更，请先刷新后再保存。",
          );
        }
        throw new MobileVaultError("invalid", "输入内容不合法，请检查后重试。");
      }
      const changes: ObjectBatchChange[] = [];
      for (const put of planned.puts) {
        const encrypted = await options.crypto.encryptObject({
          vaultKey: key,
          vaultId: snapshot.vaultId,
          generationId: snapshot.generationId,
          objectId: put.id,
          kind: put.kind,
          revision: put.revision,
          plaintext: encodeUtf8(JSON.stringify(put.value)),
        });
        assertEpoch(activeEpoch);
        if (encrypted.ciphertext.length > VAULT_LIMITS.objectCiphertextBytes) {
          throw new MobileVaultError(
            "capacity",
            "单条记录加密后超过容量上限，请缩减备注内容。",
          );
        }
        changes.push({
          kind: "put",
          expectedObjectRevision: put.expectedRevision,
          object: encrypted,
          deletedAt: put.deletedAt,
        });
      }
      for (const remove of planned.deletes) {
        changes.push(remove);
      }
      if (changes.length === 0) {
        return view();
      }
      const command = objectBatchSchema.parse({
        requestId: crypto.randomUUID(),
        vaultId: snapshot.vaultId,
        generationId: snapshot.generationId,
        expectedVaultRevision: snapshot.vaultRevision,
        expectedKeyRevision: snapshot.keyRevision,
        changes,
      });
      await dispatch({ kind: "batch", command }, activeEpoch);
      return view();
    },

    async reconcile(retry: boolean): Promise<VaultView> {
      const activeEpoch = epoch;
      if (!pending) return view();
      const job = pending;
      const receipt = await transport.receipt(job.command.requestId);
      assertEpoch(activeEpoch);
      if (receipt) {
        verifyResult(receipt, job);
        await load(activeEpoch);
        assertEpoch(activeEpoch);
        pending = null;
        prepared = null;
        recoveryKey = "";
        return view();
      }
      if (retry) {
        await dispatch(job, activeEpoch);
        return view();
      }
      pending = null;
      if (job.kind === "batch" && key) {
        await load(activeEpoch);
      }
      return view();
    },
  };
}
