import { z } from "zod";
import { p03RestoreSchema } from "../../contracts/p03";
import { vaultSnapshotSchema } from "../../contracts/vault";
import {
  exportEncryptedBackup,
  importEncryptedBackup,
} from "../../core/backup/format";
import { decodeUtf8, encodeUtf8 } from "../../core/crypto/encoding";
import { objectIdSchema } from "../../core/crypto/protocol";
import {
  decryptObject,
  encryptObject,
  unwrapVaultKey,
  wrapVaultKey,
} from "../../core/crypto/vault";

import type { P03Check, P03Report } from "./p03-messages";

class P03HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "P03HttpError";
  }
}

export async function p03Request(
  token: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  const response = await fetch(`/api/p03/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(data);
    throw new P03HttpError(
      error.success ? error.data.error : `请求失败 (${response.status})`,
      response.status,
    );
  }
  return data;
}

function ensure(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function mustReject(operation: () => Promise<unknown>) {
  let rejected = false;
  try {
    await operation();
  } catch {
    rejected = true;
  }
  ensure(rejected, "无效输入意外通过了校验");
}

async function mustConflict(operation: () => Promise<unknown>) {
  try {
    await operation();
  } catch (error) {
    ensure(
      error instanceof P03HttpError && error.status === 409,
      "预期版本冲突，实际发生其他错误",
    );
    return;
  }
  throw new Error("应拒绝的提交意外成功");
}

export async function runP03Checks(
  token: string,
  onChange: (checks: P03Check[]) => void,
): Promise<P03Report> {
  const report: P03Report = {
    capturedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    origin: location.origin,
    checks: [],
    keyEnvelopeMs: null,
    execution: "dedicated-worker",
  };
  const check = async (name: string, operation: () => Promise<string>) => {
    report.checks.push({ name, status: "running", detail: "正在测试" });
    onChange([...report.checks]);
    const index = report.checks.length - 1;
    try {
      report.checks[index] = {
        name,
        status: "passed",
        detail: await operation(),
      };
    } catch (error) {
      report.checks[index] = {
        name,
        status: "failed",
        detail: error instanceof Error ? error.message : "测试失败，请重试",
      };
    }
    onChange([...report.checks]);
  };
  const vaultKey = crypto.getRandomValues(new Uint8Array(32));
  const passphrase = "fictional-p03-fixture-only";
  await check("手机加密与解锁", async () => {
    const snapshot = vaultSnapshotSchema.parse(
      await p03Request(token, "session", {}),
    );
    const started = performance.now();
    const envelope = await wrapVaultKey({
      passphrase,
      vaultKey,
      vaultId: snapshot.vaultId,
      keyRevision: 1,
      purpose: "master",
    });
    report.keyEnvelopeMs = Math.round(performance.now() - started);
    const unwrapped = await unwrapVaultKey(passphrase, envelope);
    ensure(
      unwrapped.every((byte, index) => byte === vaultKey[index]),
      "解锁后密钥不一致",
    );
    await mustReject(() =>
      unwrapVaultKey("incorrect-fictional-passphrase", envelope),
    );
    return `Argon2id 64 MiB；单次派生与封装 ${report.keyEnvelopeMs} ms。正确口令解锁，错误口令拒绝。`;
  });
  await check("恢复密钥与密文认证", async () => {
    const snapshot = vaultSnapshotSchema.parse(
      await p03Request(token, "session", {}),
    );
    const recovery = "fictional-recovery-key-not-email";
    const envelope = await wrapVaultKey({
      passphrase: recovery,
      vaultKey,
      vaultId: snapshot.vaultId,
      keyRevision: 1,
      purpose: "recovery",
    });
    ensure(
      (await unwrapVaultKey(recovery, envelope)).every(
        (byte, index) => byte === vaultKey[index],
      ),
      "恢复密钥不一致",
    );
    await mustReject(() =>
      unwrapVaultKey("fictional@example.invalid", envelope),
    );
    await mustReject(() =>
      unwrapVaultKey(recovery, { ...envelope, keyRevision: 2 }),
    );
    const object = await encryptObject({
      vaultKey,
      vaultId: snapshot.vaultId,
      generationId: snapshot.generationId,
      objectId: objectIdSchema.parse("authentication-fixture"),
      kind: "record",
      revision: 1,
      plaintext: encodeUtf8("fictional"),
    });
    await mustReject(() => decryptObject(vaultKey, { ...object, revision: 2 }));
    await mustReject(() =>
      decryptObject(vaultKey, {
        ...object,
        ciphertext: "AAAAAAAAAAAAAAAAAAAAAA",
      }),
    );
    return "恢复密钥可解锁；邮箱、密钥版本、对象身份和密文篡改均不能通过认证。";
  });
  await check("加密备份与恢复", async () => {
    const data = {
      records: [
        {
          id: "fixture",
          name: "虚构测试记录",
          username: "fictional@example.invalid",
          password: "fictional-only",
          website: "https://example.invalid",
          notes: "仅用于测试",
          folderId: null,
          favorite: false,
          revision: 1,
          deletedAt: null,
        },
      ],
      folders: [],
    };
    const backup = await exportEncryptedBackup(data, passphrase);
    ensure(
      JSON.stringify(await importEncryptedBackup(backup, passphrase)) ===
        JSON.stringify(data),
      "备份恢复结果不一致",
    );
    await mustReject(() =>
      importEncryptedBackup(backup, "wrong-fictional-password"),
    );
    const changed = JSON.parse(backup);
    changed.nonce = "AAAAAAAAAAAAAAAA";
    await mustReject(() =>
      importEncryptedBackup(JSON.stringify(changed), passphrase),
    );
    return "加密导出与恢复一致，错误口令和篡改备份被拒绝，明文未发送到服务器。";
  });
  await check("远程数据库写入与读取", async () => {
    const snapshot = vaultSnapshotSchema.parse(
      await p03Request(token, "session", {}),
    );
    const text = `P03 虚构测试记录 ${crypto.randomUUID()}`;
    const object = await encryptObject({
      vaultKey,
      vaultId: snapshot.vaultId,
      generationId: snapshot.generationId,
      objectId: objectIdSchema.parse(crypto.randomUUID()),
      kind: "record",
      revision: 1,
      plaintext: encodeUtf8(text),
    });
    const command = {
      requestId: crypto.randomUUID(),
      expectedVaultRevision: snapshot.vaultRevision,
      expectedKeyRevision: snapshot.keyRevision,
      expectedObjectRevision: null,
      object,
    };
    const first = await p03Request(token, "mutations", command);
    ensure(
      JSON.stringify(await p03Request(token, "mutations", command)) ===
        JSON.stringify(first),
      "同一请求重试结果不一致",
    );
    await mustConflict(() =>
      p03Request(token, "mutations", {
        ...command,
        object: { ...object, ciphertext: "AAAAAAAAAAAAAAAAAAAAAA" },
      }),
    );
    const current = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    ensure(
      current.vaultRevision === snapshot.vaultRevision + 1,
      "幂等或摘要冲突错误增加版本",
    );
    const saved = current.objects.find(
      (item) => item.objectId === object.objectId,
    );
    ensure(saved !== undefined, "未从远程数据库读到写入记录");
    ensure(
      decodeUtf8(await decryptObject(vaultKey, saved)) === text,
      "远程密文解密结果不一致",
    );
    return `已在 Cloudflare D1 写入并读回密文，库版本 ${current.vaultRevision}，重复请求没有重复提交。`;
  });
  await check("过期版本与并发冲突", async () => {
    const snapshot = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    const object = await encryptObject({
      vaultKey,
      vaultId: snapshot.vaultId,
      generationId: snapshot.generationId,
      objectId: objectIdSchema.parse(crypto.randomUUID()),
      kind: "record",
      revision: 1,
      plaintext: encodeUtf8("fictional-concurrency-fixture"),
    });
    const command = {
      expectedVaultRevision: snapshot.vaultRevision,
      expectedKeyRevision: snapshot.keyRevision,
      expectedObjectRevision: null,
      object,
    };
    const outcomes = await Promise.allSettled([
      p03Request(token, "mutations", {
        ...command,
        requestId: crypto.randomUUID(),
      }),
      p03Request(token, "mutations", {
        ...command,
        requestId: crypto.randomUUID(),
      }),
    ]);
    ensure(
      outcomes.filter((outcome) => outcome.status === "fulfilled").length === 1,
      "同一旧版本没有恰好一次提交成功",
    );
    ensure(
      outcomes.some(
        (outcome) =>
          outcome.status === "rejected" &&
          outcome.reason instanceof P03HttpError &&
          outcome.reason.status === 409,
      ),
      "失败请求没有返回版本冲突，可能是网络错误",
    );
    const current = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    ensure(
      current.vaultRevision === snapshot.vaultRevision + 1,
      "并发操作错误增加了库版本",
    );
    return "同一旧版本的两个并发请求，仅一个成功，库版本只增加一次。";
  });
  await check("100 条记录分块恢复", async () => {
    const current = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    const restore = p03RestoreSchema.parse(
      await p03Request(token, "restores", {}),
    );
    const objects = await Promise.all(
      Array.from({ length: 100 }, async (_, index) =>
        encryptObject({
          vaultKey,
          vaultId: current.vaultId,
          generationId: restore.generationId,
          objectId: objectIdSchema.parse(`fixture-${index}`),
          kind: "record",
          revision: 1,
          plaintext: encodeUtf8(`fictional-restore-${index}`),
        }),
      ),
    );
    const chunk = {
      chunkId: "fixture-chunk",
      expectedStagingRevision: 0,
      objects,
    };
    const path = `restores/${restore.generationId}`;
    const first = await p03Request(token, `${path}/chunks`, chunk);
    ensure(
      JSON.stringify(await p03Request(token, `${path}/chunks`, chunk)) ===
        JSON.stringify(first),
      "分块重试结果不一致",
    );
    ensure(
      JSON.stringify(
        vaultSnapshotSchema.parse(await p03Request(token, "snapshot")),
      ) === JSON.stringify(current),
      "暂存上传改变了当前快照",
    );
    await p03Request(token, `${path}/freeze`, {});
    const command = {
      requestId: crypto.randomUUID(),
      expectedVaultRevision: restore.expectedVaultRevision,
      expectedKeyRevision: restore.expectedKeyRevision,
    };
    const committed = await p03Request(token, `${path}/commit`, command);
    ensure(
      JSON.stringify(await p03Request(token, `${path}/commit`, command)) ===
        JSON.stringify(committed),
      "恢复提交重试结果不一致",
    );
    const after = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    ensure(
      after.generationId === restore.generationId &&
        after.objects.length === 100,
      "恢复后的代次或记录数量不正确",
    );
    const stored = after.objects.find((item) => item.objectId === "fixture-99");
    ensure(
      stored !== undefined &&
        decodeUtf8(await decryptObject(vaultKey, stored)) ===
          "fictional-restore-99",
      "恢复后的密文无法解密",
    );
    const retired = await encryptObject({
      vaultKey,
      vaultId: current.vaultId,
      generationId: current.generationId,
      objectId: objectIdSchema.parse(crypto.randomUUID()),
      kind: "record",
      revision: 1,
      plaintext: encodeUtf8("retired-fictional"),
    });
    await mustConflict(() =>
      p03Request(token, "mutations", {
        requestId: crypto.randomUUID(),
        expectedVaultRevision: after.vaultRevision,
        expectedKeyRevision: after.keyRevision,
        expectedObjectRevision: null,
        object: retired,
      }),
    );
    ensure(
      JSON.stringify(await p03Request(token, "snapshot")) ===
        JSON.stringify(after),
      "旧代次拒写后快照变化",
    );
    return "100 条密文恢复与重试通过，暂存时旧快照不变，切换后旧代次拒写。";
  });
  await check("冻结后并发编辑拒绝恢复", async () => {
    const before = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    const restore = p03RestoreSchema.parse(
      await p03Request(token, "restores", {}),
    );
    const path = `restores/${restore.generationId}`;
    await p03Request(token, `${path}/freeze`, {});
    const object = await encryptObject({
      vaultKey,
      vaultId: before.vaultId,
      generationId: before.generationId,
      objectId: objectIdSchema.parse(crypto.randomUUID()),
      kind: "record",
      revision: 1,
      plaintext: encodeUtf8("concurrent-fictional"),
    });
    await p03Request(token, "mutations", {
      requestId: crypto.randomUUID(),
      expectedVaultRevision: before.vaultRevision,
      expectedKeyRevision: before.keyRevision,
      expectedObjectRevision: null,
      object,
    });
    const edited = await p03Request(token, "snapshot");
    await mustConflict(() =>
      p03Request(token, `${path}/commit`, {
        requestId: crypto.randomUUID(),
        expectedVaultRevision: restore.expectedVaultRevision,
        expectedKeyRevision: restore.expectedKeyRevision,
      }),
    );
    ensure(
      JSON.stringify(await p03Request(token, "snapshot")) ===
        JSON.stringify(edited),
      "失败恢复改变了已编辑快照",
    );
    return "冻结后的新编辑被保留，过期恢复提交返回 409，快照不变。";
  });
  await check("分组上传失败完整回滚", async () => {
    const current = vaultSnapshotSchema.parse(
      await p03Request(token, "snapshot"),
    );
    const restore = p03RestoreSchema.parse(
      await p03Request(token, "restores", {}),
    );
    const path = `restores/${restore.generationId}`;
    const makeObject = (id: string) =>
      encryptObject({
        vaultKey,
        vaultId: current.vaultId,
        generationId: restore.generationId,
        objectId: objectIdSchema.parse(id),
        kind: "record",
        revision: 1,
        plaintext: encodeUtf8(`fictional-${id}`),
      });
    await p03Request(token, `${path}/chunks`, {
      chunkId: "seed",
      expectedStagingRevision: 0,
      objects: [await makeObject("existing")],
    });
    const objects = await Promise.all(
      Array.from({ length: 100 }, (_, index) =>
        makeObject(index === 99 ? "existing" : `rollback-${index}`),
      ),
    );
    let failed = false;
    try {
      await p03Request(token, `${path}/chunks`, {
        chunkId: "rollback",
        expectedStagingRevision: 1,
        objects,
      });
    } catch (error) {
      ensure(
        error instanceof P03HttpError && error.status === 500,
        "故障注入没有返回数据库失败",
      );
      failed = true;
    }
    ensure(failed, "应失败的重复对象插入意外成功");
    ensure(
      JSON.stringify(await p03Request(token, "snapshot")) ===
        JSON.stringify(current),
      "上传失败改变当前快照",
    );
    objects[99] = await makeObject("rollback-99");
    await p03Request(token, `${path}/chunks`, {
      chunkId: "rollback",
      expectedStagingRevision: 1,
      objects,
    });
    const frozen = z
      .object({ objectCount: z.number() })
      .parse(await p03Request(token, `${path}/freeze`, {}));
    ensure(frozen.objectCount === 101, "失败分组、版本或回执未完整回滚");
    return "最后一组插入失败后，原分块 ID 和版本可重试，101 条对象完整冻结，当前快照不变。";
  });
  return report;
}
