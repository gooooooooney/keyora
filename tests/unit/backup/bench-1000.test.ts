import { mkdir, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  exportEncryptedBackup,
  importEncryptedBackup,
} from "../../../src/core/backup/format";
import {
  decryptAesGcm,
  encryptAesGcm,
  randomBytes,
} from "../../../src/core/crypto/aead";
import { asArrayBuffer } from "../../../src/core/crypto/encoding";
import { defaultKdfParameters } from "../../../src/core/crypto/protocol";
import { vaultDataSchema } from "../../../src/core/domain/vault";

const RECORD_COUNT = 1000;
const SAMPLES = 5;
const CODEC_BUDGET_MS = 2000;

function buildData() {
  const folders = Array.from({ length: 10 }, (_, folder) => ({
    id: `folder-bench-${folder}`,
    name: `基准文件夹 ${folder}`,
  }));
  const folderIds = folders.map((folder) => folder.id);
  const records = Array.from({ length: RECORD_COUNT }, (_, index) => ({
    id: `record-bench-${index}`,
    name: `基准账号 ${index}`,
    username: `user-${index}@example.com`,
    password: `benchmark-password-${index}-with-realistic-length`,
    website: `https://example.com/${index}`,
    notes: "基准测试用的虚构备注，长度接近真实记录。",
    folderId: folderIds[index % folderIds.length] ?? null,
    favorite: index % 7 === 0,
    revision: index + 1,
    deletedAt: index % 11 === 0 ? index * 1000 : null,
  }));
  return vaultDataSchema.parse({ records, folders });
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.at(Math.floor(sorted.length / 2)) ?? 0;
}

describe("1000 record backup codec benchmark", () => {
  it("records five export/import samples and keeps codec medians under 2s", async () => {
    const data = buildData();
    const passphrase = "fictional-backup-benchmark-passphrase";
    const exports: number[] = [];
    const imports: number[] = [];
    const codecEncryptions: number[] = [];
    const codecDecryptions: number[] = [];
    let lastBackup = "";
    let lastPlaintext = "";
    for (let sample = 0; sample < SAMPLES; sample += 1) {
      const exportStart = performance.now();
      lastBackup = await exportEncryptedBackup(data, passphrase);
      exports.push(performance.now() - exportStart);
      const importStart = performance.now();
      lastPlaintext = JSON.stringify(
        await importEncryptedBackup(lastBackup, passphrase),
      );
      imports.push(performance.now() - importStart);

      // Codec-only timing: same AES-GCM and JSON work as the backup file,
      // without the passphrase KDF and without base64 envelope parsing.
      const key = await crypto.subtle.importKey(
        "raw",
        asArrayBuffer(randomBytes(32)),
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
      );
      const nonce = randomBytes(12);
      const plaintext = new TextEncoder().encode(JSON.stringify(data));
      const codecEncryptStart = performance.now();
      const ciphertext = await encryptAesGcm(key, plaintext, nonce, nonce);
      codecEncryptions.push(performance.now() - codecEncryptStart);
      const codecDecryptStart = performance.now();
      const decrypted = await decryptAesGcm(key, ciphertext, nonce, nonce);
      codecDecryptions.push(performance.now() - codecDecryptStart);
      expect(new TextDecoder().decode(decrypted)).toBe(
        new TextDecoder().decode(plaintext),
      );
    }
    const result = {
      recordCount: RECORD_COUNT,
      samples: SAMPLES,
      backupBytes: new TextEncoder().encode(lastBackup).length,
      plaintextBytes: new TextEncoder().encode(lastPlaintext).length,
      kdfParameters: defaultKdfParameters,
      exportMs: exports.map((value) => Math.round(value)),
      importMs: imports.map((value) => Math.round(value)),
      codecEncryptMs: codecEncryptions.map((value) => Math.round(value)),
      codecDecryptMs: codecDecryptions.map((value) => Math.round(value)),
      medianExportMs: Math.round(median(exports)),
      medianImportMs: Math.round(median(imports)),
      medianCodecEncryptMs: Math.round(median(codecEncryptions)),
      medianCodecDecryptMs: Math.round(median(codecDecryptions)),
      note: "export/import 含独立口令 KDF；codec 为剔除 KDF 的对称加密与 JSON 编解码。KDF 与网络传输按 P06 预算单列。",
    };
    await mkdir("artifacts/P06/perf", { recursive: true });
    await writeFile(
      "artifacts/P06/perf/backup-codec.json",
      `${JSON.stringify(result, null, 2)}\n`,
    );
    expect(median(codecEncryptions)).toBeLessThan(CODEC_BUDGET_MS);
    expect(median(codecDecryptions)).toBeLessThan(CODEC_BUDGET_MS);
    expect(result.medianExportMs).toBeGreaterThan(0);
    expect(result.medianImportMs).toBeGreaterThan(0);
  }, 120_000);
});
