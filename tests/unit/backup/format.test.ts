import { describe, expect, it } from "vitest";
import { createDemoData } from "../../../src/adapters/demo/seed";
import {
  exportEncryptedBackup,
  importEncryptedBackup,
} from "../../../src/core/backup/format";

describe("encrypted backup format", () => {
  it("round-trips the validated vault data with an independent passphrase", async () => {
    const data = createDemoData();
    const backup = await exportEncryptedBackup(
      data,
      "fictional-backup-passphrase",
    );
    expect(backup).not.toContain("Demo-secret");
    expect(
      await importEncryptedBackup(backup, "fictional-backup-passphrase"),
    ).toEqual(data);
    await expect(
      importEncryptedBackup(backup, "wrong-passphrase"),
    ).rejects.toThrow();
  }, 30_000);

  it("rejects a changed authentication header before returning data", async () => {
    const backup = await exportEncryptedBackup(
      createDemoData(),
      "fictional-backup-passphrase",
    );
    const changed = JSON.parse(backup) as {
      version: number;
      [key: string]: unknown;
    };
    changed.version = 2;
    await expect(
      importEncryptedBackup(
        JSON.stringify(changed),
        "fictional-backup-passphrase",
      ),
    ).rejects.toThrow();
  }, 30_000);
});
