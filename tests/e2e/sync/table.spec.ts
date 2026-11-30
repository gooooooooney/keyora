import {
  category,
  expect,
  fillRecord,
  refresh,
  saveRecord,
  seedRecords,
  setup,
  test,
} from "./helpers";

test("table pages, masks passwords, and edits an account from its row", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  const { records } = await seedRecords(page, 22, { folder: true });
  await refresh(page);
  const table = page.getByRole("table", { name: "账号表格" });
  await expect(table.getByRole("row")).toHaveCount(21);
  await expect(
    table.getByText(records[0].password, { exact: true }),
  ).toHaveCount(0);
  const sort = table.getByRole("button", { name: "账号", exact: true });
  await expect(sort).toHaveCSS("border-top-width", "0px");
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
  const drawer = page.getByRole("dialog", { name: "编辑账号" });
  await expect(drawer).toBeVisible();
  const desktop = await page.evaluate(
    () => matchMedia("(min-width: 768px)").matches,
  );
  await expect(drawer).toHaveAttribute(
    "data-swipe-direction",
    desktop ? "right" : "down",
  );
  await expect(drawer).toHaveCSS(desktop ? "right" : "bottom", "0px");
  await expect(drawer.locator("fieldset")).toHaveCSS("border-top-width", "0px");
  await expect(drawer.getByText("登录信息", { exact: true })).toBeVisible();
  await expect(drawer.getByText("账号详情", { exact: true })).toBeVisible();
  await drawer.getByLabel("名称", { exact: true }).fill("表格中编辑的账号");
  await page.getByRole("button", { name: "保存账号" }).click();
  await expect(page.getByRole("heading", { name: "编辑账号" })).toHaveCount(0);
  await page.getByRole("button", { name: "返回账号列表" }).click();
  await page.getByLabel("搜索账号").fill("表格中编辑的账号");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(
    table.getByText("表格中编辑的账号", { exact: true }),
  ).toBeVisible();

  const renamed = "表格中编辑的账号";
  await table.getByRole("button", { name: `${renamed} 的更多操作` }).click();
  await page.getByRole("menuitem", { name: "移至回收站" }).click();
  await expect(table.getByText(renamed, { exact: true })).toHaveCount(0);

  await category(page, "trash");
  await table.getByRole("button", { name: `${renamed} 的更多操作` }).click();
  await expect(page.getByRole("menuitem", { name: "查看详情" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "移至回收站" })).toHaveCount(
    0,
  );
  await page.getByRole("menuitem", { name: "永久删除", exact: true }).click();
  const purge = page.getByRole("dialog", { name: "永久删除账号？" });
  await purge.getByRole("button", { name: "永久删除", exact: true }).click();
  await expect(purge).toBeHidden();
  await expect(table.getByText(renamed, { exact: true })).toHaveCount(0);
});

test("newly added account appears first on page 1 even from page 2 and persists after refresh", async ({
  page,
  member,
}) => {
  await setup(page, member);
  await seedRecords(page, 22);
  await refresh(page);
  const table = page.getByRole("table", { name: "账号表格" });
  await table.getByRole("button", { name: "账号", exact: true }).click();
  await page.getByRole("button", { name: "下一页" }).click();
  await expect(table.getByRole("row")).toHaveCount(3);

  await page.getByRole("button", { name: "新增账号", exact: true }).click();
  await fillRecord(page, {
    name: "刚新增的置顶账号",
    username: "newest@example.com",
    password: "fictional-newest-password!",
    website: "https://newest.example.com",
  });
  await saveRecord(page);
  await page.getByRole("button", { name: "返回账号列表" }).click();

  await expect(
    table
      .getByRole("row")
      .nth(1)
      .getByText("刚新增的置顶账号", { exact: true }),
  ).toBeVisible();
  await refresh(page);
  await expect(
    table
      .getByRole("row")
      .nth(1)
      .getByText("刚新增的置顶账号", { exact: true }),
  ).toBeVisible();
});
