import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { promisify } from "node:util";
import { exportEncryptedBackup } from "../../../src/core/backup/format";
import { p05Master } from "./environment";
import {
  expect,
  refresh,
  seedRecords,
  selectRecord,
  setup,
  snapshot,
  test,
} from "./helpers";

const execute = promisify(execFile);

test("p06 review recording shows backup export success and wrong passphrase rejection", async ({
  page,
  member,
}) => {
  test.skip(
    process.env.KEYORA_P06_RECORD !== "1",
    "The P06 review recording is generated separately from functional runs.",
  );
  test.setTimeout(120_000);
  const began = Date.now();
  const directory = "artifacts/P06/review";
  await mkdir(directory, { recursive: true });
  await setup(page, member);
  await page.waitForTimeout(3000);
  const seeded = await seedRecords(page, 2, { folder: true });
  await refresh(page);
  await selectRecord(page, seeded.records[0].name);
  await page.waitForTimeout(2500);

  const passphrase = "fictional-independent-backup-passphrase";
  await page.getByRole("button", { name: "导出", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "导出加密备份", exact: true })
    .click();
  const exportDialog = page.getByRole("dialog", { name: "导出加密备份" });
  await exportDialog.getByLabel("验证主密码").fill(p05Master);
  await exportDialog.getByLabel("独立备份口令").fill(passphrase);
  await exportDialog.getByLabel("确认备份口令").fill(passphrase);
  await Promise.all([
    page.waitForEvent("download"),
    exportDialog.getByRole("button", { name: "下载备份" }).click(),
  ]);
  await expect(exportDialog).toHaveCount(0);
  await page.waitForTimeout(3000);
  await page.screenshot({
    path: `${directory}/backup-export-success.png`,
    fullPage: true,
  });

  const source = await exportEncryptedBackup(
    {
      records: [
        {
          id: "record-p06-review",
          name: "还原审阅账号",
          username: "restore-review@example.com",
          password: "fictional-restore-marker",
          website: "",
          notes: "",
          folderId: null,
          favorite: false,
          revision: 1,
          deletedAt: null,
        },
      ],
      folders: [],
    },
    passphrase,
  );
  const before = await snapshot(page);
  await page.getByRole("button", { name: "从备份还原" }).click();
  const restore = page.getByRole("dialog", { name: "从备份还原" });
  await restore.getByLabel("备份文件").setInputFiles({
    name: "source.json",
    mimeType: "application/json",
    buffer: Buffer.from(source),
  });
  await restore.getByLabel("验证主密码").fill(p05Master);
  await restore.getByLabel("备份口令").fill("wrong-fictional-passphrase");
  await restore.getByRole("button", { name: "校验备份" }).click();
  await expect(restore.getByRole("alert")).toContainText("无法校验备份");
  expect(await snapshot(page)).toEqual(before);
  await page.waitForTimeout(2500);
  await page.screenshot({
    path: `${directory}/restore-wrong-passphrase.png`,
    fullPage: true,
  });
  await restore.getByRole("button", { name: "取消" }).click();
  await expect(restore).toHaveCount(0);

  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定", exact: true }),
  ).toBeVisible();
  const padding = 34_000 - (Date.now() - began);
  if (padding > 0) await page.waitForTimeout(padding);
  const video = page.video();
  if (!video) throw new Error("Playwright video recording is required.");
  await page.close();
  const path = await video.path();
  await execute("ffmpeg", [
    "-y",
    "-i",
    path,
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "26",
    "-movflags",
    "+faststart",
    `${directory}/flow.mp4`,
  ]);
  const probe = await execute("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    `${directory}/flow.mp4`,
  ]);
  const duration = Number(probe.stdout.trim());
  expect(duration).toBeGreaterThanOrEqual(30);
  expect(duration).toBeLessThanOrEqual(60);
});
