import {
  createRecord,
  expect,
  otherDevice,
  setup,
  snapshot,
  test,
} from "./helpers";

test("imports browser CSV into the encrypted vault without replacing existing records", async ({
  browser,
  page,
  member,
}) => {
  await setup(page, member);
  await createRecord(page, { name: "原有账号" });
  const before = await snapshot(page);
  const open = page.getByRole("button", { name: "导入浏览器密码" });
  const dialog = page.getByRole("dialog", { name: "导入浏览器密码" });
  const file = dialog.getByLabel("密码 CSV 文件");
  const preview = dialog.getByRole("button", { name: "预览", exact: true });
  const submit = dialog.getByRole("button", { name: "导入并同步" });
  const password = "fictional-browser,pwd";
  const row = `浏览器账号,https://browser.example,user,"${password}","第一行, ""引号""\n第二行"`;
  const header = "\uFEFFname,url,username,password,note\r\n";
  const csv = {
    name: "browser-passwords.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `${header}${row}\r\n无密码,https://invalid.example,user,,\r\n${row}\r\n`,
    ),
  };

  await open.click();
  await file.setInputFiles({
    ...csv,
    buffer: Buffer.from(`${header}${row}\r\n"broken`),
  });
  await preview.click();
  await expect(dialog.getByRole("alert")).toContainText("引号格式有误");
  expect(await snapshot(page)).toEqual(before);

  const overlay = page.locator('[data-slot="dialog-overlay"]');
  const drag = (type: "dragenter" | "dragleave" | "drop") =>
    overlay.evaluate(
      (element, { type, name, contents }) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(
          new File([contents], name, { type: "text/csv" }),
        );
        element.dispatchEvent(
          new DragEvent(type, {
            bubbles: true,
            cancelable: true,
            dataTransfer,
          }),
        );
      },
      { type, name: csv.name, contents: csv.buffer.toString("utf8") },
    );
  const dropOverlay = page.locator('[data-slot="csv-drop-overlay"]');
  const dropBorder = dropOverlay.locator('[data-slot="csv-drop-border"]');

  await drag("dragenter");
  await expect(dropOverlay).toHaveCSS("opacity", "1");
  await expect(dropOverlay).toContainText("松开以选择 CSV 文件");
  await expect(dropBorder).toHaveCSS("border-top-style", "dashed");
  await drag("dragleave");
  await expect(dropOverlay).toHaveCSS("opacity", "0");
  await drag("dragenter");
  await expect(dropOverlay).toHaveCSS("opacity", "1");
  await drag("drop");
  await expect(dropOverlay).toHaveCSS("opacity", "0");
  await expect(dialog.getByRole("status")).toHaveText(csv.name);
  expect(await snapshot(page)).toEqual(before);
  await preview.click();
  await expect(dialog.getByText("2 条通过校验，1 条有问题")).toBeVisible();
  await expect(dialog.getByText("第 3 条", { exact: true })).toBeVisible();
  await expect(dialog.getByText("缺少密码")).toBeVisible();
  await expect(submit).toBeDisabled();
  expect(await snapshot(page)).toEqual(before);
  const skipIssues = dialog.getByRole("checkbox", {
    name: "跳过有问题的记录，只导入通过校验的记录",
  });
  await skipIssues.check();
  const [batch] = await Promise.all([
    page.waitForResponse((response) =>
      response.url().endsWith("/vault/batches"),
    ),
    submit.click(),
  ]);
  expect(batch.ok()).toBe(true);
  expect(batch.request().postData()).not.toContain(password);
  await expect(dialog).toHaveCount(0);
  const imported = await snapshot(page);
  expect(imported?.objects).toHaveLength(2);

  await open.click();
  await file.setInputFiles(csv);
  await preview.click();
  await expect(skipIssues).not.toBeChecked();
  await skipIssues.check();
  await submit.click();
  await expect(dialog).toHaveCount(0);
  expect(await snapshot(page)).toEqual(imported);

  const device = await otherDevice(browser, page, member);
  try {
    await expect(
      device.page.getByText("浏览器账号", { exact: true }),
    ).toBeVisible();
    await expect(
      device.page.getByText("原有账号", { exact: true }),
    ).toBeVisible();
  } finally {
    await device.context.close();
  }
});
