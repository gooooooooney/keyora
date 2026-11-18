import { expect, refresh, seedRecords, setup, test } from "./helpers";

test("table pages, masks passwords, and edits an account from its row", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  const { records } = await seedRecords(page, 22, { folder: true });
  await refresh(page);
  await page.getByRole("button", { name: "关闭密码库提示" }).click();
  const table = page.getByRole("table", { name: "账号表格" });
  await expect(table.getByRole("row")).toHaveCount(21);
  await expect(
    table.getByText(records[0].password, { exact: true }),
  ).toHaveCount(0);
  const sort = table.getByRole("button", { name: "账号", exact: true });
  await sort.click();
  await expect(table.getByRole("columnheader").first()).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(table.getByRole("row")).toHaveCount(3);
  await page.getByRole("button", { name: "上一页" }).click();
  await expect(table.getByRole("row")).toHaveCount(21);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(table.getByRole("row").nth(1)).toBeInViewport({ ratio: 0.35 });
  await page.screenshot({ path: info.outputPath("vault-table.png") });

  const name = records[0].name;
  await table.getByRole("button", { name: `显示 ${name} 的密码` }).click();
  await expect(
    table.getByText(records[0].password, { exact: true }),
  ).toBeVisible();
  await table.getByRole("button", { name: `隐藏 ${name} 的密码` }).click();
  await expect(
    table.getByText(records[0].password, { exact: true }),
  ).toHaveCount(0);

  const menu = table.getByRole("button", { name: `${name} 的更多操作` });
  await menu.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "复制密码" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();

  await table
    .getByRole("button", { name: `编辑 ${name}`, exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "编辑账号" })).toBeVisible();
  await page.getByLabel("名称", { exact: true }).fill("表格中编辑的账号");
  await page.getByRole("button", { name: "保存账号" }).click();
  await expect(page.getByRole("heading", { name: "编辑账号" })).toHaveCount(0);
  await page.getByRole("button", { name: "返回账号列表" }).click();
  await page.getByLabel("搜索账号").fill("表格中编辑的账号");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(
    table.getByText("表格中编辑的账号", { exact: true }),
  ).toBeVisible();
});
