import { z } from "zod";
import { MAX_BACKUP_BYTES } from "../core/backup/format";
import {
  biometricCredentialIdSchema,
  biometricEnvelopeSchema,
  biometricModeSchema,
  biometricWrappingSecretSchema,
} from "../core/crypto/biometric";
import {
  generationIdSchema,
  objectIdSchema,
  vaultIdSchema,
} from "../core/crypto/protocol";
import {
  browserCredentialSchema,
  MAX_BROWSER_CSV_RECORDS,
} from "../core/domain/browser-csv";
import {
  folderColorSchema,
  folderSchema,
  recordSchema,
  vaultDataSchema,
} from "../core/domain/vault";

export const recordDraftSchema = recordSchema
  .omit({
    id: true,
    revision: true,
    deletedAt: true,
    modifiedAt: true,
  })
  .strict();
export const vaultIntentSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("save-record"),
      id: objectIdSchema,
      baseRevision: z.number().int().positive().nullable(),
      draft: recordDraftSchema,
      baseGenerationId: generationIdSchema,
      baseKeyRevision: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      kind: z.enum(["favorite", "trash", "restore", "purge"]),
      id: objectIdSchema,
      baseRevision: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("create-folder"),
      color: folderColorSchema.optional(),
      name: folderSchema.shape.name,
    })
    .strict(),
  z
    .object({
      kind: z.literal("rename-folder"),
      color: folderColorSchema.optional(),
      id: objectIdSchema,
      name: folderSchema.shape.name,
      baseRevision: z.number().int().positive(),
      baseGenerationId: generationIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("delete-folder"),
      id: objectIdSchema,
      baseVaultRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z.strictObject({
    kind: z.literal("import-browser-csv"),
    credentials: z
      .array(browserCredentialSchema)
      .min(1)
      .max(MAX_BROWSER_CSV_RECORDS),
    baseGenerationId: generationIdSchema,
    baseKeyRevision: z.number().int().positive(),
  }),
  z.object({ kind: z.literal("clean-expired") }).strict(),
]);
export type VaultIntent = z.infer<typeof vaultIntentSchema>;

const openViewSchema = z
  .object({
    kind: z.literal("open"),
    data: vaultDataSchema,
    vaultId: vaultIdSchema,
    generationId: generationIdSchema,
    keyRevision: z.number().int().positive(),
    vaultRevision: z.number().int().nonnegative(),
    objectRevisions: z.array(
      z
        .object({
          id: objectIdSchema,
          kind: z.enum(["record", "folder"]),
          revision: z.number().int().positive(),
        })
        .strict(),
    ),
    write: z.enum(["idle", "unknown"]),
  })
  .strict();
export const vaultViewSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("absent") }).strict(),
  z.object({ kind: z.literal("locked") }).strict(),
  z
    .object({
      kind: z.literal("recovery"),
      recoveryKey: z.string(),
      write: z.enum(["idle", "unknown"]),
    })
    .strict(),
  openViewSchema,
]);
export type VaultView = z.infer<typeof vaultViewSchema>;
export type OpenVaultView = z.infer<typeof openViewSchema>;

const backupExportTaskSchema = z
  .object({
    kind: z.literal("export-backup"),
    masterPassword: z.string().min(1).max(4096),
    passphrase: z.string().min(12).max(2000),
  })
  .strict();
const csvExportTaskSchema = z.strictObject({
  kind: z.literal("export-csv"),
  masterPassword: backupExportTaskSchema.shape.masterPassword,
});
export type BackupExportTask = z.infer<
  typeof backupExportTaskSchema | typeof csvExportTaskSchema
>;

const backupRestoreTaskSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("preview-backup"),
    file: z.string().min(1).max(MAX_BACKUP_BYTES),
    masterPassword: backupExportTaskSchema.shape.masterPassword,
    passphrase: z.string().min(1).max(2000),
  }),
  z.strictObject({
    kind: z.literal("restore-backup"),
    generationId: generationIdSchema,
  }),
]);
export type BackupRestoreTask = z.infer<typeof backupRestoreTaskSchema>;
const keyChangeTaskSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("prepare-key-change"),
    method: z.enum(["master", "recovery"]),
    currentSecret: z.string().min(1).max(4096),
    newMaster: z.string().min(12).max(4096),
  }),
  z.strictObject({
    kind: z.literal("confirm-key-change"),
    accountPassword: z.string().min(1).max(128),
    recoverySuffix: z.string().length(8),
  }),
  z.strictObject({ kind: z.literal("cancel-key-change") }),
]);
export type KeyChangeTask = z.infer<typeof keyChangeTaskSchema>;
const deleteAccountTaskSchema = z.strictObject({
  kind: z.literal("delete-account"),
  accountPassword: z.string().min(1).max(128),
  masterPassword: z.string().min(1).max(4096).nullable(),
});
export type DeleteAccountTask = z.infer<typeof deleteAccountTaskSchema>;
const wrapBiometricKeyTaskSchema = z.strictObject({
  kind: z.literal("wrap-biometric-key"),
  mode: biometricModeSchema,
  accountEmail: z.string().min(1).max(320),
  credentialId: biometricCredentialIdSchema,
  wrappingSecret: biometricWrappingSecretSchema,
});
export type WrapBiometricKeyTask = z.infer<typeof wrapBiometricKeyTaskSchema>;
/** 规范化账号邮箱：只用于本机缓存键与离线回退，不作为授权依据。 */
export const accountEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(320);
const unlockBiometricTaskSchema = z.strictObject({
  kind: z.literal("unlock-biometric"),
  accountEmail: accountEmailSchema,
  envelope: biometricEnvelopeSchema,
  wrappingSecret: biometricWrappingSecretSchema,
  /** 离线快速解锁：优先读本机密文缓存，跳过网络请求。 */
  preferCache: z.boolean().optional(),
});
export type UnlockBiometricTask = z.infer<typeof unlockBiometricTaskSchema>;
export const vaultTaskSchema = z.discriminatedUnion("kind", [
  ...backupRestoreTaskSchema.options,
  ...keyChangeTaskSchema.options,
  deleteAccountTaskSchema,
  backupExportTaskSchema,
  csvExportTaskSchema,
  wrapBiometricKeyTaskSchema,
  unlockBiometricTaskSchema,
  z
    .object({
      kind: z.literal("inspect"),
      accountEmail: accountEmailSchema,
      /** 离线快速检视：优先读本机密文缓存，跳过网络请求。 */
      preferCache: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("prepare-setup"),
      masterPassword: z.string().min(12).max(4096),
    })
    .strict(),
  z
    .object({
      kind: z.literal("confirm-setup"),
      recoverySuffix: z.string().length(8),
    })
    .strict(),
  z
    .object({
      kind: z.literal("unlock"),
      accountEmail: accountEmailSchema,
      masterPassword: z.string().min(1).max(4096),
      /** 离线快速解锁：优先读本机密文缓存，跳过网络请求。 */
      preferCache: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("refresh"),
      cleanup: z.boolean(),
      accountEmail: accountEmailSchema,
    })
    .strict(),
  z.object({ kind: z.literal("apply"), intent: vaultIntentSchema }).strict(),
  z.object({ kind: z.literal("reconcile"), retry: z.boolean() }).strict(),
]);
export type VaultTask = z.infer<typeof vaultTaskSchema>;
export const vaultRequestSchema = z
  .object({ id: z.string().uuid(), task: vaultTaskSchema })
  .strict();
export const vaultProblemSchema = z.enum([
  "invalid",
  "locked",
  "conflict",
  "capacity",
  "expired",
  "unavailable",
  "integrity",
  "unknown",
]);
export type VaultProblem = z.infer<typeof vaultProblemSchema>;
export const vaultReplySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("biometric-key-wrapped"),
    id: z.string().uuid(),
    view: openViewSchema,
    envelope: biometricEnvelopeSchema,
  }),
  z.strictObject({
    kind: z.literal("account-deleted"),
    id: z.string().uuid(),
  }),
  z.strictObject({
    kind: z.literal("csv-export"),
    id: z.string().uuid(),
    view: openViewSchema,
    csv: z.string().min(1).max(MAX_BACKUP_BYTES),
  }),
  z.strictObject({
    kind: z.literal("key-change-prepared"),
    id: z.string().uuid(),
    view: vaultViewSchema,
    recoveryKey: z.string(),
  }),
  z.strictObject({
    kind: z.literal("backup-preview"),
    id: z.string().uuid(),
    view: openViewSchema,
    generationId: generationIdSchema,
    records: z.number().int().nonnegative(),
    folders: z.number().int().nonnegative(),
    trash: z.number().int().nonnegative(),
  }),
  z
    .object({
      kind: z.literal("backup"),
      id: z.string().uuid(),
      view: openViewSchema,
      encryptedFile: z.string().min(1).max(MAX_BACKUP_BYTES),
    })
    .strict(),
  z
    .object({
      kind: z.literal("result"),
      id: z.string().uuid(),
      view: vaultViewSchema,
      /** 仅当当前视图来自本机离线快照时出现，savedAt 是快照拉取时间。 */
      offline: z
        .object({ savedAt: z.number().int().nonnegative() })
        .strict()
        .optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("error"),
      id: z.string().uuid(),
      code: vaultProblemSchema,
      message: z.string(),
      view: vaultViewSchema,
    })
    .strict(),
]);
export type VaultReply = z.infer<typeof vaultReplySchema>;
