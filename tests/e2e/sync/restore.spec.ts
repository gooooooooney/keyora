import { exportEncryptedBackup } from "../../../src/core/backup/format";
import { p05Master } from "./environment";
import {
  createRecord,
  expect,
  otherDevice,
  selectRecord,
  setup,
  snapshot,
  test,
} from "./helpers";

const passphrase = "fictional-independent-restore-passphrase";

test("restore keeps the current vault on interruption or conflict and replaces it after confirmation", async ({
  page,
  browser,
  member,
}) => {
  await setup(page, member);
  await createRecord(page, { name: "当前虚构账号" });
  const source = await exportEncryptedBackup(
    {
      folders: [{ id: "imported-folder", name: "导入文件夹" }],
      records: [
        {
          id: "imported-record",
          name: "导入虚构账号",
          username: "",
          password: "fictional-restore-marker",
          website: "",
          notes: "",
          folderId: "imported-folder",
          favorite: true,
          revision: 1,
          deletedAt: null,
        },
        {
          id: "imported-trash",
          name: "导入回收站账号",
          username: "",
          password: "fictional-trash-marker",
          website: "",
          notes: "",
          folderId: null,
          favorite: false,
          revision: 2,
          deletedAt: Date.now(),
        },
      ],
    },
    passphrase,
  );
  const restore = page.getByRole("dialog", { name: "从备份还原" });
  async function backupCurrent() {
    await page.getByRole("button", { name: "导出", exact: true }).click();
    await page
      .getByRole("menuitem", { name: "导出加密备份", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "导出加密备份" });
    await dialog.getByLabel("验证主密码").fill(p05Master);
    await dialog.getByLabel("独立备份口令").fill(passphrase);
    await dialog.getByLabel("确认备份口令").fill(passphrase);
    await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("button", { name: "下载备份" }).click(),
    ]);
    await expect(dialog).toHaveCount(0);
  }
  async function preview(password: string) {
    await restore.getByLabel("备份文件").setInputFiles({
      name: "source.json",
      mimeType: "application/json",
      buffer: Buffer.from(source),
    });
    await restore.getByLabel("验证主密码").fill(p05Master);
    await restore.getByLabel("备份口令").fill(password);
    await restore.getByRole("button", { name: "校验备份" }).click();
  }
  async function confirm() {
    await expect(
      restore.getByText("备份校验通过。账号 1 个，文件夹 1 个，回收站 1 个。"),
    ).toBeVisible();
    const submit = restore.getByRole("button", { name: "确认替换" });
    await expect(submit).toBeDisabled();
    await restore.getByLabel("我已保存当前密码库的加密备份").check();
    await submit.click();
  }

  await backupCurrent();
  const before = await snapshot(page);
  await page.getByRole("button", { name: "从备份还原" }).click();
  await preview("wrong-fictional-passphrase");
  await expect(restore.getByRole("alert")).toContainText("无法校验备份");
  expect(await snapshot(page)).toEqual(before);

  await page
    .context()
    .route("**/restores/*/chunks", (route) => route.abort("failed"), {
      times: 1,
    });
  await preview(passphrase);
  await confirm();
  await expect(restore.getByRole("alert")).toContainText(
    "暂存中断，当前密码库未替换",
  );
  expect(await snapshot(page)).toEqual(before);

  const device = await otherDevice(browser, page, member);
  try {
    await page.context().route(
      "**/restores/*/freeze",
      async (route) => {
        await createRecord(device.page, { name: "另一设备新增账号" });
        await route.continue();
      },
      { times: 1 },
    );
    await preview(passphrase);
    await confirm();
    await expect(restore.getByRole("alert")).toContainText("密码库已有更新");
    const afterConflict = await snapshot(page);
    expect(afterConflict?.generationId).toBe(before?.generationId);
    expect(afterConflict?.vaultRevision).toBe((before?.vaultRevision ?? 0) + 1);
  } finally {
    await device.context.close();
  }
  await restore.getByRole("button", { name: "取消" }).click();
  await backupCurrent();
  await page.getByRole("button", { name: "从备份还原" }).click();
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/restores"))
      writes.push(request.postData() ?? "");
  });
  await page.context().route(
    "**/restores/*/commit",
    async (route) => {
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  const receipt = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/vault/requests/") &&
      response.status() === 200,
  );
  await preview(passphrase);
  await confirm();
  await receipt;
  await expect(restore).toHaveCount(0);
  await selectRecord(page, "导入虚构账号");
  const after = await snapshot(page);
  expect(after?.generationId).not.toBe(before?.generationId);
  expect(after?.objects).toHaveLength(3);
  expect(after?.trash).toHaveLength(1);
  expect(writes.length).toBeGreaterThan(0);
  for (const secret of [
    p05Master,
    passphrase,
    "fictional-restore-marker",
    "导入虚构账号",
  ]) {
    expect(writes.join("\n")).not.toContain(secret);
  }
});
