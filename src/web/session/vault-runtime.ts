import {
  VaultHttpError,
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
  VAULT_LIMITS,
} from "../../contracts/vault";
import type {
  BackupExportTask,
  VaultProblem,
  VaultReply,
  VaultTask,
  VaultView,
} from "../../contracts/vault-worker";
import { exportEncryptedBackup } from "../../core/backup/format";
import { randomBytes } from "../../core/crypto/aead";
import {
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
  folderSchema,
  RETENTION_MS,
  recordSchema,
  type VaultData,
  vaultDataSchema,
} from "../../core/domain/vault";
import { DraftConflict, planVaultIntent } from "../../core/sync/plan";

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
) {
  let key: Uint8Array | null = null;
  let snapshot: AccountVault | null | undefined;
  let data: VaultData | null = null;
  let recoveryKey = "";
  let prepared: CreateVault | null = null;
  let pending: Pending | null = null;
  let disposed = false;
  let tail: Promise<unknown> = Promise.resolve();
  function alive() {
    if (disposed) throw new VaultRuntimeError("locked", "密码库已锁定。");
  }
  function clear() {
    key?.fill(0);
    key = null;
    data = null;
    recoveryKey = "";
    prepared = null;
    pending = null;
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
  async function load() {
    const next = await transport.snapshot();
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
    if (!key || !snapshot || !data)
      throw new VaultRuntimeError("locked", "请先解锁密码库。");
    if (pending)
      throw new VaultRuntimeError("unknown", "请先确认上一次保存结果。");
    let plan: ReturnType<typeof planVaultIntent>;
    try {
      plan = planVaultIntent(data, snapshot, intent, clock());
    } catch (error) {
      if (error instanceof DraftConflict) throw error;
      throw new VaultRuntimeError(
        "invalid",
        "请检查名称、密码和文件夹后重试。",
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
  async function exportBackup(
    id: string,
    task: BackupExportTask,
  ): Promise<VaultReply> {
    if (!key || !data || pending)
      throw new VaultRuntimeError("invalid", "请先解锁并核对保存结果。");
    if (task.masterPassword === task.passphrase)
      throw new VaultRuntimeError("invalid", "备份口令需与主密码不同。");

    await load();
    const current = view();
    if (current.kind !== "open" || !snapshot || !key)
      throw new VaultRuntimeError("locked", "请先解锁密码库。");
    const verifiedKey = await unwrapVaultKey(
      task.masterPassword,
      snapshot.masterEnvelope,
    ).catch(() => null);
    const verified = verifiedKey?.every((byte, index) => byte === key?.[index]);
    verifiedKey?.fill(0);
    alive();
    if (!verified)
      throw new VaultRuntimeError("invalid", "主密码不正确，无法导出备份。");

    try {
      const encryptedFile = await exportEncryptedBackup(
        current.data,
        task.passphrase,
      );
      alive();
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
  async function handle(task: Exclude<VaultTask, BackupExportTask>) {
    alive();
    switch (task.kind) {
      case "inspect":
        if (!key && !prepared) {
          snapshot = await transport.snapshot();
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
        const next = await transport.snapshot();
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
        await apply({ kind: "clean-expired" });
        break;
      }
      case "refresh":
        if (pending) break;
        if (!key) {
          snapshot = await transport.snapshot();
          alive();
          break;
        }
        await load();
        if (task.cleanup && key) await apply({ kind: "clean-expired" });
        break;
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
          if (task.kind === "export-backup")
            return await exportBackup(id, task);
          return { kind: "result", id, view: await handle(task) };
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
      snapshot = null;
    },
  };
}
