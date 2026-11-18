import { readFile } from "node:fs/promises";
import { p05Master } from "./environment";
import { createRecord, expect, setup, snapshot, test } from "./helpers";

test("exports plaintext CSV only after master verification and escapes formula-like cells", async ({
  page,
  member,
}) => {
  await setup(page, member);
  await createRecord(page, {
    name: "＝1+2",
    username: " +2",
    password: "@fictional-csv-password",
    website: "https://example.com/",
    notes: '第一行, "引号"\n第二行',
  });
  await createRecord(page, { name: "回收站中的虚构账号" });
  await page.getByRole("button", { name: "删除账号", exact: true }).click();
  await expect.poll(async () => (await snapshot(page))?.trash.length).toBe(1);
  const before = await snapshot(page);

  let downloads = 0;
  const writes: string[] = [];
  page.on("download", () => {
    downloads++;
  });
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  await page.getByRole("button", { name: "导出", exact: true }).click();
  await page.getByRole("menuitem", { name: "导出明文 CSV" }).click();
  const dialog = page.getByRole("dialog", { name: "导出明文 CSV" });
  await expect(dialog.getByText("CSV 不加密，包含明文密码。")).toBeVisible();
  const password = dialog.getByLabel("验证主密码");
  const submit = dialog.getByRole("button", { name: "确认导出明文 CSV" });
  await password.fill(member.password);
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("主密码不正确");
  expect(downloads).toBe(0);
  await password.fill(p05Master);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    submit.click(),
  ]);
  expect(download.suggestedFilename()).toBe("keyora.csv");
  expect(downloads).toBe(1);
  expect(writes).toEqual([]);
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toBe(
    '\uFEFF"名称","用户名","密码","网址","备注"\r\n' +
      '"\'＝1+2","\' +2","\'@fictional-csv-password","https://example.com/","第一行, ""引号""\n第二行"',
  );
  await expect(dialog).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
});
