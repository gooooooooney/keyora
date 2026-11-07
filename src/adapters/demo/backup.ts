import { z } from "zod";
import { type VaultData, vaultDataSchema } from "../../core/domain/vault";

export async function demoProof(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

const backupSchema = z.object({
  format: z.literal("keyora-demo-backup"),
  version: z.literal(1),
  warning: z.literal("UNENCRYPTED_DEMO_DATA_ONLY"),
  proof: z.string(),
  checksum: z.string(),
  data: vaultDataSchema,
});

export async function exportDemoBackup(
  data: VaultData,
  passphrase: string,
): Promise<string> {
  if (passphrase.length < 8) throw new Error("演示备份口令至少 8 位。");
  data = vaultDataSchema.parse(data);
  return JSON.stringify(
    {
      format: "keyora-demo-backup",
      version: 1,
      warning: "UNENCRYPTED_DEMO_DATA_ONLY",
      proof: await demoProof(passphrase),
      checksum: await demoProof(JSON.stringify(data)),
      data,
    },
    null,
    2,
  );
}

export async function parseDemoBackup(
  text: string,
  passphrase: string,
): Promise<VaultData> {
  if (new TextEncoder().encode(text).length > 2 * 1024 * 1024)
    throw new Error("演示备份不能超过 2 MB。");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error("备份文件不是有效的 JSON。");
  }
  const result = backupSchema.safeParse(input);
  if (!result.success) throw new Error("备份格式、记录或文件夹关联无效。");
  if ((await demoProof(passphrase)) !== result.data.proof)
    throw new Error("备份口令不正确。");
  if (
    (await demoProof(JSON.stringify(result.data.data))) !== result.data.checksum
  )
    throw new Error("备份已损坏，当前数据未改变。");
  return result.data.data;
}
