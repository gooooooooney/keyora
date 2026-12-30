import {
  VaultHttpError,
  type VaultReadOptions,
  type VaultTransport,
} from "../../adapters/http/vault/client";
import {
  type AccountVault,
  type CommittedRequest,
  type CreateVault,
  createVaultSchema,
  type ObjectBatch,
  type ObjectBatchChange,
  objectBatchSchema,
  type RotateVaultKeys,
  rotateVaultKeysSchema,
  VAULT_LIMITS,
} from "../../contracts/vault";
import type {
  BackupExportTask,
  BackupRestoreTask,
  DeleteAccountTask,
  KeyChangeTask,
  UnlockBiometricTask,
  VaultProblem,
  VaultReply,
  VaultTask,
  VaultView,
  WrapBiometricKeyTask,
} from "../../contracts/vault-worker";
import {
  exportEncryptedBackup,
  importEncryptedBackup,
} from "../../core/backup/format";
import { randomBytes } from "../../core/crypto/aead";
import {
  unwrapVaultKeyFromBiometric,
  wrapVaultKeyForBiometric,
} from "../../core/crypto/biometric";
import {
  decodeBase64Url,
  decodeUtf8,
  encodeBase64Url,
  encodeUtf8,
} from "../../core/crypto/encoding";
import { vaultIdSchema } from "../../core/crypto/protocol";
import {
  decryptObject,
  encryptObject,
  unwrapVaultKey,
  wrapVaultKey,
} from "../../core/crypto/vault";
import {
  csvFor,
  folderSchema,
  RETENTION_MS,
  recordSchema,
  type VaultData,
  vaultDataSchema,
} from "../../core/domain/vault";
import { DraftConflict, planVaultIntent } from "../../core/sync/plan";
import type {
  CachedVaultSnapshot,
  SnapshotCache,
} from "../../core/vault/snapshot-cache";
import { prepareRestore } from "./prepare-restore";

type Pending =
  | { kind: "create"; command: CreateVault }
  | { kind: "batch"; command: ObjectBatch };
class VaultRuntimeError extends Error {
  constructor(
    readonly code: VaultProblem,
    message: string,
  ) {
    super(message);
  }
}
export function createVaultRuntime(
  transport: VaultTransport,
  clock: () => number = Date.now,
  cache: SnapshotCache | null = null,
) {
  let key: Uint8Array | null = null;
  let snapshot: AccountVault | null | undefined;
  let data: VaultData | null = null;
  let recoveryKey = "";
  let keyChange: { command: RotateVaultKeys; suffix: string } | null = null;
  let prepared: CreateVault | null = null;
  let pending: Pending | null = null;
  let replacement: Awaited<ReturnType<typeof prepareRestore>> | null = null;
  let safetyBackup: AccountVault | null = null;
  let disposed = false;
  let tail: Promise<unknown> = Promise.resolve();
  let accountEmail = "";
  let offlineSavedAt: number | null = null;
  function alive() {
    if (disposed) throw new VaultRuntimeError("locked", "密码库已锁定。");
  }
  function clear() {
    key?.fill(0);
    key = null;
    data = null;
    recoveryKey = "";
    keyChange = null;
    prepared = null;
    pending = null;
    replacement = null;
    safetyBackup = null;
  }
  /**
   * 读取服务器快照。仅在全新解锁/检视路径（allowOffline=true）才回退到
   * 本机密文缓存；load() 的重载路径（保存确认、主密码复核等）不做回退，
   * 避免把刚提交的修改显示回旧快照或误标离线状态。
   *
   * 离线/弱网快速路径：preferCache、已处于离线展示或浏览器报告断网时，
   * 直接读本机缓存返回（0ms 网络等待）；普通在线路径在本地确有缓存时
   * 改用 3 秒短超时快速探测服务器，超时或断网立即回退刚读出的缓存，
   * 避免弱网环境下解锁长时间等待。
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
      const localFirst =
        options?.preferCache === true ||
        (options?.preferCache !== false &&
          typeof navigator !== "undefined" &&
          navigator.onLine === false);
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
  function view(): VaultView {
    if (recoveryKey)
      return {
        kind: "recovery",
        recoveryKey,
        write: pending ? "unknown" : "idle",
      };
    if (data && snapshot && key)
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
    return { kind: snapshot === null ? "absent" : "locked" };
  }
  async function decode(next: AccountVault): Promise<VaultData> {
    if (!key) throw new VaultRuntimeError("locked", "请先解锁密码库。");
    const libraryKey = key;
    const decoded = await Promise.all(
      next.objects.map(async (object) => {
        const value: unknown = JSON.parse(
          decodeUtf8(await decryptObject(libraryKey, object)),
        );
        alive();
        if (object.kind === "record") {
          const record = recordSchema.strict().parse(value);
          if (
            record.id !== object.objectId ||
            record.revision !== object.revision
          )
            throw new Error("Invalid record identity.");
          const metadata = next.trash.find(
            (item) => item.objectId === object.objectId,
          );
          if (
            record.deletedAt === null
              ? Boolean(metadata)
              : !metadata ||
                metadata.deletedAt !== record.deletedAt ||
                metadata.purgeAt !== record.deletedAt + RETENTION_MS
          )
            throw new Error("Invalid trash state.");
          return { kind: "record" as const, value: record };
        }
        const folder = folderSchema.strict().parse(value);
        if (folder.id !== object.objectId)
          throw new Error("Invalid folder identity.");
        return { kind: "folder" as const, value: folder };
      }),
    );
    alive();
    if (new Set(decoded.map((item) => item.value.id)).size !== decoded.length)
      throw new Error("Duplicate identity.");
    return vaultDataSchema.parse({
      records: decoded.flatMap((item) =>
        item.kind === "record" ? [item.value] : [],
      ),
      folders: decoded.flatMap((item) =>
        item.kind === "folder" ? [item.value] : [],
      ),
    });
  }
  async function load(readOptions?: VaultReadOptions) {
    const next = await fetchSnapshot(false, readOptions);
    alive();
    if (!next) {
      clear();
      snapshot = null;
      return;
    }
    if (
      snapshot &&
      (next.vaultId !== snapshot.vaultId ||
        next.keyRevision !== snapshot.keyRevision ||
        next.generationId !== snapshot.generationId)
    ) {
      clear();
      snapshot = next;
      throw new VaultRuntimeError(
        "locked",
        "密码库整体内容或密钥已更新，请重新解锁。",
      );
    }
    const decoded = await decode(next);
    alive();
    snapshot = next;
    data = decoded;
  }
  function verifyResult(result: CommittedRequest, job: Pending) {
    if (
      result.requestId !== job.command.requestId ||
      result.generationId !== job.command.generationId
    )
      throw new VaultRuntimeError(
        "integrity",
        "保存回执与请求不一致，请重新解锁。",
      );
    if (job.kind === "create") {
      if (
        !("kind" in result) ||
        result.kind !== "vault-created" ||
        result.vaultId !== job.command.vaultId
      )
        throw new VaultRuntimeError(
          "integrity",
          "建库回执不一致，请重新解锁。",
        );
    } else if (
      !("kind" in result) ||
      result.kind !== "batch-committed" ||
      result.vaultRevision !== job.command.expectedVaultRevision + 1 ||
      result.changedCount !== job.command.changes.length
    ) {
      throw new VaultRuntimeError("integrity", "保存回执不一致，请重新解锁。");
    }
  }
  async function settle(job: Pending, result: CommittedRequest) {
    verifyResult(result, job);
    await load();
    alive();
    pending = null;
    prepared = null;
    recoveryKey = "";
  }
  async function dispatch(job: Pending) {
    pending = job;
    try {
      const result =
        job.kind === "create"
          ? await transport.create(job.command)
          : await transport.batch(job.command);
      alive();
      await settle(job, result);
    } catch (error) {
      alive();
      if (error instanceof VaultHttpError && error.kind === "conflict") {
        pending = null;
        if (job.kind === "create") {
          clear();
          snapshot = await transport.snapshot();
          alive();
        } else await load();
        throw new VaultRuntimeError(
          "conflict",
          "当前版本已有变化，请核对后再保存。",
        );
      }
      if (
        error instanceof VaultHttpError &&
        (error.kind === "capacity" || error.kind === "invalid")
      ) {
        pending = null;
        throw error;
      }
      if (error instanceof VaultHttpError && error.kind === "expired")
        throw error;
      if (error instanceof VaultRuntimeError) throw error;
      throw new VaultRuntimeError(
        "unknown",
        "保存结果尚未确认，请核对结果或重试原请求。",
      );
    }
  }
  async function apply(
    intent: Extract<VaultTask, { kind: "apply" }>["intent"],
  ) {
    if (offlineSavedAt)
      throw new VaultRuntimeError(
        "unavailable",
        "当前显示的是离线快照，联网刷新后才能保存修改。",
      );
    if (pending)
      throw new VaultRuntimeError("unknown", "请先确认上一次保存结果。");
    if (key && intent.kind === "import-browser-csv") await load();
    if (!key || !snapshot || !data)
      throw new VaultRuntimeError("locked", "请先解锁密码库。");
    let plan: ReturnType<typeof planVaultIntent>;
    try {
      plan = planVaultIntent(data, snapshot, intent, clock());
    } catch (error) {
      if (error instanceof DraftConflict) throw error;
      throw new VaultRuntimeError(
        "invalid",
        intent.kind === "import-browser-csv"
          ? "导入会超过密码库的账号上限，请减少导入条数后重试。"
          : "请检查名称、密码和文件夹后重试。",
      );
    }
    if (plan.puts.length + plan.deletes.length === 0) return;
    const libraryKey = key;
    const header = snapshot;
    const puts = await Promise.all(
      plan.puts.map(
        async (put): Promise<ObjectBatchChange> => ({
          kind: "put",
          expectedObjectRevision: put.expectedRevision,
          object: await encryptObject({
            vaultKey: libraryKey,
            vaultId: header.vaultId,
            generationId: header.generationId,
            objectId: put.id,
            kind: put.kind,
            revision: put.revision,
            plaintext: encodeUtf8(JSON.stringify(put.value)),
          }),
          deletedAt: put.deletedAt,
        }),
      ),
    );
    alive();
    const command = objectBatchSchema.parse({
      requestId: crypto.randomUUID(),
      vaultId: header.vaultId,
      generationId: header.generationId,
      expectedVaultRevision: header.vaultRevision,
      expectedKeyRevision: header.keyRevision,
      changes: [...puts, ...plan.deletes],
    });
    if (
      command.changes.some(
        (change) =>
          change.kind === "put" &&
          change.object.ciphertext.length > VAULT_LIMITS.objectCiphertextBytes,
      ) ||
      encodeUtf8(JSON.stringify(command)).length > VAULT_LIMITS.batchBodyBytes
    )
      throw new VaultRuntimeError(
        "capacity",
        "本次修改过大，请减少内容后重试。",
      );
    await dispatch({ kind: "batch", command });
  }
  async function verifyMaster(masterPassword: string, message: string) {
    await load();
    const current = view();
    if (current.kind !== "open" || !snapshot || !key)
      throw new VaultRuntimeError("locked", "请先解锁密码库。");
    const verifiedKey = await unwrapVaultKey(
      masterPassword,
      snapshot.masterEnvelope,
    ).catch(() => null);
    const verified = verifiedKey?.every((byte, index) => byte === key?.[index]);
    verifiedKey?.fill(0);
    alive();
    if (!verified) throw new VaultRuntimeError("invalid", message);

    return { current, base: snapshot, vaultKey: key };
  }
  async function restoreBackup(
    id: string,
    task: BackupRestoreTask,
  ): Promise<VaultReply> {
    const prepared = replacement;
    replacement = null;
    if (!key || !data || pending)
      throw new VaultRuntimeError("invalid", "请先解锁并核对保存结果。");
    if (task.kind === "preview-backup") {
      const { current, base, vaultKey } = await verifyMaster(
        task.masterPassword,
        "主密码不正确，无法还原。",
      );
      if (
        safetyBackup?.generationId !== base.generationId ||
        safetyBackup.vaultRevision !== base.vaultRevision ||
        safetyBackup.keyRevision !== base.keyRevision
      )
        throw new VaultRuntimeError("conflict", "请先导出当前版本的加密备份。");
      try {
        const imported = await importEncryptedBackup(
          task.file,
          task.passphrase,
        );
        alive();
        replacement = await prepareRestore(imported, base, vaultKey, alive);
        const trash = imported.records.filter(
          (record) => record.deletedAt !== null,
        ).length;
        return {
          kind: "backup-preview",
          id,
          view: current,
          generationId: replacement.generationId,
          records: imported.records.length - trash,
          folders: imported.folders.length,
          trash,
        };
      } catch (error) {
        alive();
        throw new VaultRuntimeError(
          error instanceof RangeError ? "capacity" : "invalid",
          "无法校验备份，请检查文件、口令和容量限制。",
        );
      }
    }
    if (!prepared || prepared.generationId !== task.generationId)
      throw new VaultRuntimeError("invalid", "请重新校验备份。");
    const {
      generationId,
      manifestDigest,
      objectCount,
      expectedVaultRevision,
      expectedKeyRevision,
    } = prepared;
    await load();
    if (
      snapshot?.generationId !== prepared.baseGenerationId ||
      snapshot.vaultRevision !== expectedVaultRevision ||
      snapshot.keyRevision !== expectedKeyRevision
    )
      throw new VaultRuntimeError(
        "conflict",
        "密码库已更新，请备份当前版本后重试。",
      );
    try {
      const stage = await transport.restore.start(generationId);
      alive();
      if (
        stage.generationId !== generationId ||
        stage.expectedVaultRevision !== expectedVaultRevision ||
        stage.expectedKeyRevision !== expectedKeyRevision
      )
        throw new VaultRuntimeError(
          "conflict",
          "密码库已更新，请备份当前版本后重试。",
        );
      for (const chunk of prepared.chunks) {
        const result = await transport.restore.upload(generationId, chunk);
        alive();
        if (
          result.generationId !== generationId ||
          result.chunkId !== chunk.chunkId ||
          result.stagingRevision !== chunk.expectedStagingRevision + 1 ||
          result.objectCount !== chunk.objects.length
        )
          throw new VaultRuntimeError(
            "invalid",
            "暂存回执不一致，请重新校验备份。",
          );
      }
      const frozen = await transport.restore.freeze(generationId);
      alive();
      if (
        frozen.generationId !== generationId ||
        frozen.manifestDigest !== manifestDigest ||
        frozen.objectCount !== objectCount
      )
        throw new VaultRuntimeError(
          "invalid",
          "暂存摘要不一致，请重新校验备份。",
        );
    } catch (error) {
      if (error instanceof VaultHttpError && error.kind === "unknown")
        throw new VaultRuntimeError(
          "unavailable",
          "暂存中断，当前密码库未替换。请重新校验备份后重试。",
        );
      throw error;
    }
    const requestId = crypto.randomUUID();
    try {
      const result = await transport.restore
        .commit(generationId, {
          requestId,
          manifestDigest,
          expectedVaultRevision,
          expectedKeyRevision,
        })
        .catch(async (error: unknown) => {
          if (!(error instanceof VaultHttpError) || error.kind !== "unknown")
            throw error;
          return await transport.receipt(requestId);
        });
      alive();
      if (
        !result ||
        !("manifestDigest" in result) ||
        result.requestId !== requestId ||
        result.generationId !== generationId ||
        result.manifestDigest !== manifestDigest ||
        result.objectCount !== objectCount ||
        result.vaultRevision !== expectedVaultRevision + 1
      )
        throw new VaultRuntimeError(
          "unknown",
          "还原结果尚未确认。请重新解锁并核对当前密码库。",
        );
      const next = await fetchSnapshot(false);
      alive();
      if (
        !next ||
        next.generationId !== generationId ||
        next.vaultId !== snapshot?.vaultId ||
        next.keyRevision !== expectedKeyRevision
      )
        throw new VaultRuntimeError("locked", "请重新解锁以读取当前密码库。");
      data = await decode(next);
      alive();
      snapshot = next;
      safetyBackup = null;
      return { kind: "result", id, view: view() };
    } catch (error) {
      if (
        error instanceof VaultHttpError &&
        ["conflict", "invalid", "capacity", "expired"].includes(error.kind)
      )
        throw error;
      clear();
      alive();
      throw new VaultRuntimeError("unknown", "请重新解锁并核对还原结果。");
    }
  }
  async function exportBackup(
    id: string,
    task: BackupExportTask,
  ): Promise<VaultReply> {
    if (!key || !data || pending)
      throw new VaultRuntimeError("invalid", "请先解锁并核对保存结果。");
    if (
      task.kind === "export-backup" &&
      task.masterPassword === task.passphrase
    )
      throw new VaultRuntimeError("invalid", "备份口令需与主密码不同。");

    const { current, base } = await verifyMaster(
      task.masterPassword,
      "主密码不正确，无法导出备份。",
    );
    if (task.kind === "export-csv")
      return {
        kind: "csv-export",
        id,
        view: current,
        csv: csvFor(current.data),
      };
    try {
      const encryptedFile = await exportEncryptedBackup(
        current.data,
        task.passphrase,
      );
      alive();
      safetyBackup = base;
      return { kind: "backup", id, view: current, encryptedFile };
    } catch (error) {
      if (error instanceof RangeError)
        throw new VaultRuntimeError(
          "capacity",
          "密码库内容超过单个备份的大小限制。",
        );
      throw error;
    }
  }
  async function changeKeys(
    id: string,
    task: KeyChangeTask,
  ): Promise<VaultReply> {
    alive();
    if (task.kind === "cancel-key-change") {
      keyChange = null;
      return { kind: "result", id, view: view() };
    }
    if (pending || recoveryKey)
      throw new VaultRuntimeError("invalid", "请先完成当前操作。");
    if (task.kind === "prepare-key-change") {
      keyChange = null;
      if ((task.method === "master") !== Boolean(key))
        throw new VaultRuntimeError("invalid", "请从当前密码库页面重新操作。");
      const base = await transport.snapshot();
      alive();
      if (!base) throw new VaultRuntimeError("invalid", "未找到密码库。");
      if (
        key &&
        snapshot &&
        (base.vaultId !== snapshot.vaultId ||
          base.generationId !== snapshot.generationId ||
          base.keyRevision !== snapshot.keyRevision)
      ) {
        clear();
        throw new VaultRuntimeError("locked", "密码库已更新，请重新解锁。");
      }
      const envelope =
        task.method === "master" ? base.masterEnvelope : base.recoveryEnvelope;
      const proof = await unwrapVaultKey(
        task.method === "recovery"
          ? task.currentSecret.trim()
          : task.currentSecret,
        envelope,
      ).catch(() => null);
      try {
        alive();
        if (
          !proof ||
          (key && !proof.every((byte, index) => byte === key?.[index]))
        )
          throw new VaultRuntimeError(
            "invalid",
            task.method === "master"
              ? "当前主密码不正确。"
              : "恢复密钥不正确。",
          );
        if (!key && base.objects[0]) {
          try {
            await decryptObject(proof, base.objects[0]);
          } catch {
            throw new VaultRuntimeError("integrity", "无法验证密码库内容。");
          }
        }
        const newRecovery = encodeBase64Url(randomBytes(32));
        const { vaultId, generationId, keyRevision } = base;
        const wrapping = {
          vaultKey: proof,
          vaultId,
          keyRevision: keyRevision + 1,
        };
        const masterEnvelope = await wrapVaultKey({
          ...wrapping,
          passphrase: task.newMaster,
          purpose: "master",
        });
        alive();
        const recoveryEnvelope = await wrapVaultKey({
          ...wrapping,
          passphrase: newRecovery,
          purpose: "recovery",
        });
        alive();
        keyChange = {
          command: rotateVaultKeysSchema.parse({
            requestId: crypto.randomUUID(),
            vaultId,
            generationId,
            expectedKeyRevision: keyRevision,
            masterEnvelope,
            recoveryEnvelope,
          }),
          suffix: newRecovery.slice(-8),
        };
        if (!key) snapshot = base;
        return {
          kind: "key-change-prepared",
          id,
          view: view(),
          recoveryKey: newRecovery,
        };
      } finally {
        proof?.fill(0);
      }
    }
    if (!keyChange || keyChange.suffix !== task.recoverySuffix)
      throw new VaultRuntimeError(
        "invalid",
        "请核对新恢复密钥的末尾 8 个字符。",
      );
    const { command } = keyChange;
    try {
      const result = await transport
        .rotateKeys(command, task.accountPassword)
        .catch(async (error: unknown) => {
          if (error instanceof VaultHttpError && error.kind !== "unknown")
            throw error;
          return await transport.receipt(command.requestId).catch(() => null);
        });
      alive();
      if (
        !result ||
        !("kind" in result) ||
        result.kind !== "vault-keys-rotated" ||
        result.requestId !== command.requestId ||
        result.vaultId !== command.vaultId ||
        result.generationId !== command.generationId ||
        result.keyRevision !== command.expectedKeyRevision + 1
      )
        throw new VaultRuntimeError(
          "unknown",
          "更新结果尚未确认，请保留新恢复密钥并重试确认。",
        );
      clear();
      // 旧主密码的旧信封不再可用：清掉本机密文缓存，避免离线残留。
      if (accountEmail && cache) void cache.clear(accountEmail);
      return { kind: "result", id, view: { kind: "locked" } };
    } catch (error) {
      if (error instanceof VaultHttpError && error.kind === "conflict")
        keyChange = null;
      throw error;
    }
  }
  async function deleteAccount(
    id: string,
    task: DeleteAccountTask,
  ): Promise<VaultReply> {
    if (pending || keyChange || recoveryKey)
      throw new VaultRuntimeError("invalid", "请先完成当前操作。");
    let expectedVault = null;
    if (task.masterPassword === null) {
      const base = await transport.snapshot();
      alive();
      if (base)
        throw new VaultRuntimeError("locked", "请先解锁密码库并验证主密码。");
    } else {
      const { base } = await verifyMaster(
        task.masterPassword,
        "主密码不正确，无法删除账户。",
      );
      expectedVault = {
        vaultId: base.vaultId,
        generationId: base.generationId,
        keyRevision: base.keyRevision,
      };
    }
    try {
      await transport.deleteAccount({
        expectedVault,
        accountPassword: task.accountPassword,
      });
    } catch (error) {
      if (error instanceof VaultHttpError && error.kind !== "unknown")
        throw error;
      clear();
      alive();
      throw new VaultRuntimeError(
        "unknown",
        "删除结果尚未确认，请重新登录核对账户状态。",
      );
    }
    clear();
    alive();
    return { kind: "account-deleted", id };
  }
  async function wrapBiometricKey(
    id: string,
    task: WrapBiometricKeyTask,
  ): Promise<VaultReply> {
    alive();
    const current = view();
    if (current.kind !== "open" || !key || !snapshot || !data || pending)
      throw new VaultRuntimeError("locked", "请先解锁密码库后再启用生物识别。");
    const secret = decodeBase64Url(task.wrappingSecret);
    try {
      const envelope = await wrapVaultKeyForBiometric({
        secret,
        vaultKey: key,
        mode: task.mode,
        accountEmail: task.accountEmail,
        credentialId: task.credentialId,
        vaultId: snapshot.vaultId,
        generationId: snapshot.generationId,
        keyRevision: snapshot.keyRevision,
      });
      alive();
      return {
        kind: "biometric-key-wrapped",
        id,
        view: current,
        envelope,
      };
    } finally {
      secret.fill(0);
    }
  }
  async function handle(
    task: Exclude<
      VaultTask,
      | BackupExportTask
      | BackupRestoreTask
      | KeyChangeTask
      | DeleteAccountTask
      | WrapBiometricKeyTask
    >,
  ) {
    alive();
    switch (task.kind) {
      case "inspect":
        accountEmail = task.accountEmail ?? accountEmail;
        if (!key && !prepared) {
          snapshot = await fetchSnapshot(true, {
            preferCache: task.preferCache,
          });
          alive();
        }
        break;
      case "prepare-setup": {
        if (pending)
          throw new VaultRuntimeError("unknown", "请先确认上一次保存结果。");
        clear();
        const vaultId = vaultIdSchema.parse(crypto.randomUUID());
        const libraryKey = randomBytes(32);
        const recovery = encodeBase64Url(randomBytes(32));
        let adopted = false;
        try {
          const masterEnvelope = await wrapVaultKey({
            passphrase: task.masterPassword,
            vaultKey: libraryKey,
            vaultId,
            keyRevision: 1,
            purpose: "master",
          });
          const recoveryEnvelope = await wrapVaultKey({
            passphrase: recovery,
            vaultKey: libraryKey,
            vaultId,
            keyRevision: 1,
            purpose: "recovery",
          });
          alive();
          key = libraryKey;
          adopted = true;
          recoveryKey = recovery;
          prepared = createVaultSchema.parse({
            requestId: crypto.randomUUID(),
            vaultId,
            generationId: crypto.randomUUID(),
            masterEnvelope,
            recoveryEnvelope,
          });
        } finally {
          if (!adopted) libraryKey.fill(0);
        }
        break;
      }
      case "confirm-setup":
        if (
          !prepared ||
          !recoveryKey ||
          task.recoverySuffix !== recoveryKey.slice(-8)
        )
          throw new VaultRuntimeError(
            "invalid",
            "请核对恢复密钥的末尾 8 个字符。",
          );
        if (pending)
          throw new VaultRuntimeError("unknown", "请先核对建库结果。");
        await dispatch({ kind: "create", command: prepared });
        break;
      case "unlock": {
        clear();
        accountEmail = task.accountEmail ?? accountEmail;
        // clear() 不会重置 offlineSavedAt：上一次已离线时解锁默认走本地优先，
        // 避免输入主密码后再次撞网等待；手动刷新/重检则不走本地优先以便恢复在线。
        const next = await fetchSnapshot(true, {
          preferCache: task.preferCache ?? offlineSavedAt !== null,
        });
        alive();
        if (!next) {
          snapshot = null;
          break;
        }
        snapshot = next;
        try {
          const unwrapped = await unwrapVaultKey(
            task.masterPassword,
            next.masterEnvelope,
          );
          try {
            alive();
          } catch (error) {
            unwrapped.fill(0);
            throw error;
          }
          key = unwrapped;
          const decoded = await decode(next);
          alive();
          data = decoded;
        } catch (error) {
          clear();
          if (disposed) throw error;
          throw new VaultRuntimeError(
            "invalid",
            "主密码不正确，或密码库内容已损坏。",
          );
        }
        if (!offlineSavedAt) await apply({ kind: "clean-expired" });
        break;
      }
      case "unlock-biometric": {
        const unlockTask: UnlockBiometricTask = task;
        clear();
        accountEmail = task.accountEmail ?? accountEmail;
        const next = await fetchSnapshot(true, {
          preferCache: task.preferCache ?? offlineSavedAt !== null,
        });
        alive();
        if (!next) {
          snapshot = null;
          break;
        }
        snapshot = next;
        if (
          next.vaultId !== unlockTask.envelope.vaultId ||
          next.keyRevision !== unlockTask.envelope.keyRevision ||
          next.generationId !== unlockTask.envelope.generationId
        ) {
          clear();
          throw new VaultRuntimeError(
            "invalid",
            "密码库密钥或版本已更新，请使用主密码重新解锁。",
          );
        }
        const secret = decodeBase64Url(unlockTask.wrappingSecret);
        try {
          const unwrapped = await unwrapVaultKeyFromBiometric(
            secret,
            unlockTask.envelope,
          );
          try {
            alive();
          } catch (error) {
            unwrapped.fill(0);
            throw error;
          }
          key = unwrapped;
          const decoded = await decode(next);
          alive();
          data = decoded;
        } catch (error) {
          clear();
          if (disposed) throw error;
          throw new VaultRuntimeError(
            "invalid",
            "生物识别凭据已失效，请使用主密码解锁。",
          );
        } finally {
          secret.fill(0);
        }
        if (!offlineSavedAt) await apply({ kind: "clean-expired" });
        break;
      }
      case "refresh": {
        accountEmail = task.accountEmail ?? accountEmail;
        if (pending) break;
        const offlineProbe: VaultReadOptions | undefined =
          offlineSavedAt !== null
            ? { timeoutMs: 4000, retry: false }
            : undefined;
        if (!key) {
          snapshot = await fetchSnapshot(true, {
            preferCache: false,
            ...offlineProbe,
          });
          alive();
          break;
        }
        try {
          await load(offlineProbe);
        } catch (error) {
          // 已解锁时后台刷新断网不锁定：保留当前明文，并标记为离线内容。
          if (
            error instanceof VaultHttpError &&
            error.kind === "unavailable" &&
            data
          ) {
            offlineSavedAt = offlineSavedAt ?? clock();
            break;
          }
          throw error;
        }
        if (task.cleanup && key && !offlineSavedAt)
          await apply({ kind: "clean-expired" });
        break;
      }
      case "apply":
        await apply(task.intent);
        break;
      case "reconcile": {
        if (!pending) break;
        const job = pending;
        const receipt = await transport.receipt(job.command.requestId);
        alive();
        if (receipt) await settle(job, receipt);
        else if (task.retry) await dispatch(job);
        else
          throw new VaultRuntimeError(
            "unknown",
            "尚未查到保存回执，请稍后再查或重试原请求。",
          );
        break;
      }
      default: {
        const unreachable: never = task;
        throw new Error(String(unreachable));
      }
    }
    return view();
  }
  return {
    execute(id: string, task: VaultTask): Promise<VaultReply> {
      const operation = tail.then(async (): Promise<VaultReply> => {
        try {
          if (task.kind === "delete-account")
            return await deleteAccount(id, task);
          if (task.kind === "wrap-biometric-key")
            return await wrapBiometricKey(id, task);
          if (
            task.kind === "prepare-key-change" ||
            task.kind === "confirm-key-change" ||
            task.kind === "cancel-key-change"
          )
            return await changeKeys(id, task);
          if (task.kind === "preview-backup" || task.kind === "restore-backup")
            return await restoreBackup(id, task);
          if (task.kind === "export-backup" || task.kind === "export-csv")
            return await exportBackup(id, task);
          const view = await handle(task);
          return {
            kind: "result",
            id,
            view,
            ...(offlineSavedAt !== null
              ? { offline: { savedAt: offlineSavedAt } }
              : {}),
          };
        } catch (error) {
          if (error instanceof DraftConflict)
            return {
              kind: "error",
              id,
              code: "conflict",
              message: "当前记录已有变化，请核对当前版本。",
              view: view(),
            };
          const problem =
            error instanceof VaultRuntimeError
              ? error
              : error instanceof VaultHttpError
                ? new VaultRuntimeError(error.kind, error.message)
                : new VaultRuntimeError(
                    "integrity",
                    "密码库内容无法验证，请重新解锁。",
                  );
          if (problem.code === "expired" || problem.code === "integrity")
            clear();
          return {
            kind: "error",
            id,
            code: problem.code,
            message: problem.message,
            view: disposed ? { kind: "locked" } : view(),
          };
        }
      });
      tail = operation;
      return operation;
    },
    dispose() {
      disposed = true;
      clear();
      accountEmail = "";
      offlineSavedAt = null;
      snapshot = null;
    },
  };
}
