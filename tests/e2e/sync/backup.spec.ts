import { readFile } from "node:fs/promises";
import { importEncryptedBackup } from "../../../src/core/backup/format";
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

test("backup download encrypts the saved vault with an independent passphrase", async ({
  page,
  member,
}) => {
  await setup(page, member);
  const seeded = await seedRecords(page, 2, { folder: true });
  await refresh(page);
  await selectRecord(page, seeded.records[0].name);
  await page.getByRole("button", { name: "删除账号", exact: true }).click();
  await expect.poll(async () => (await snapshot(page))?.trash.length).toBe(1);
  const before = await snapshot(page);
  const passphrase = "fictional-independent-backup-passphrase";
  let downloads = 0;
  const posts: string[] = [];
  page.on("download", () => {
    downloads++;
  });
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.postData() ?? "");
  });
  await page.getByRole("button", { name: "导出", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "导出加密备份", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "导出加密备份" });
  await dialog.getByLabel("验证主密码").fill(member.password);
  await dialog.getByLabel("独立备份口令").fill(passphrase);
  await dialog.getByLabel("确认备份口令").fill(passphrase);
  const submit = dialog.getByRole("button", { name: "下载备份", exact: true });
  await submit.click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "主密码不正确，无法导出备份。",
  );
  expect(downloads).toBe(0);

  await dialog.getByLabel("验证主密码").fill(p05Master);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    submit.click(),
  ]);
  expect(download.suggestedFilename()).toBe("keyora-backup.json");
  const file = await readFile(await download.path(), "utf8");
  expect(downloads).toBe(1);
  expect(posts).toEqual([]);
  expect(file).not.toContain(passphrase);
  expect(file).not.toContain(p05Master);
  expect(file).not.toContain(seeded.records[0].password);
  expect(file).not.toContain(seeded.records[0].name);
  await expect(importEncryptedBackup(file, p05Master)).rejects.toThrow();
  const decoded = await importEncryptedBackup(file, passphrase);
  expect(decoded.folders).toEqual([
    { id: seeded.records[0].folderId, name: "虚构批量文件夹" },
  ]);
  expect(decoded.records).toHaveLength(2);
  expect(
    decoded.records.find((record) => record.id === seeded.records[0].id),
  ).toMatchObject({
    name: seeded.records[0].name,
    password: seeded.records[0].password,
    favorite: true,
    deletedAt: before?.trash[0].deletedAt,
  });
  expect(
    decoded.records.find((record) => record.id === seeded.records[1].id),
  ).toEqual(seeded.records[1]);
  expect(await snapshot(page)).toEqual(before);
  await expect(dialog).toHaveCount(0);
});
