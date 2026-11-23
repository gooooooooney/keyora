import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { category, MASTER, scenario, unlock } from "../helpers";

async function createRecord(page: Parameters<typeof unlock>[0], name: string) {
  await page.getByRole("button", { name: "新增账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill(name);
  await page
    .getByLabel("用户名或邮箱", { exact: true })
    .fill("second@example.com");
  await page.getByLabel(/^密码 \*/).fill("Demo-new-record!");
  await page
    .getByLabel("网址", { exact: true })
    .fill("https://mail.example.com");
  await page
    .getByLabel("备注", { exact: true })
    .fill("已有备注也必须可再次编辑");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

test("creates, searches and edits multiple accounts for one site", async ({
  page,
}) => {
  await unlock(page);
  await createRecord(page, "第二个邮箱");
  await category(page, "全部账号");
  await page
    .getByRole("searchbox", { name: "搜索账号" })
    .fill("second@example.com");
  await expect(page.getByRole("link", { name: /^第二个邮箱/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^个人邮箱/ })).toHaveCount(0);
  await page.getByRole("link", { name: /^第二个邮箱/ }).click();
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel("备注", { exact: true }).fill("中文与特殊字符 <&> 🗝️");
  await page.getByText("生成随机密码", { exact: true }).click();
  await page.getByLabel(/^密码长度/).fill("32");
  await page.getByRole("button", { name: "生成并填入" }).click();
  expect((await page.getByLabel(/^密码 \*/).inputValue()).length).toBe(32);
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(page.getByText("中文与特殊字符 <&> 🗝️")).toBeVisible();
});

test("offline saves retain the draft and succeed only after retry", async ({
  page,
}) => {
  await unlock(page, "/vault/items/mail");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("断网时的草稿");
  await scenario(page, "offline");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("断网");
  await expect(page.getByLabel(/^名称/)).toHaveValue("断网时的草稿");
  await scenario(page, "normal");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "断网时的草稿", exact: true }),
  ).toBeVisible();
});

test("conflicts show both versions and require an explicit choice", async ({
  page,
}) => {
  await unlock(page, "/vault/items/mail");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("我的邮箱修改");
  await scenario(page, "conflict");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  const panel = page.getByRole("region", { name: "版本冲突" });
  await expect(
    panel.getByText("另一设备的修改（演示）", { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText("我的邮箱修改", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保留我的修改", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "我的邮箱修改", exact: true }),
  ).toBeVisible();
});

test("leaving a dirty editor requires confirmation", async ({ page }) => {
  await unlock(page, "/vault/items/mail");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("不能静默丢失的草稿");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "放弃未保存的修改？" });
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel(/^名称/)).toHaveValue("不能静默丢失的草稿");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await dialog.getByRole("button", { name: "放弃修改", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "个人邮箱", exact: true }),
  ).toBeVisible();
});

test("discarding a pending save leaves the stored record unchanged", async ({
  page,
}) => {
  await page.clock.install();
  await unlock(page, "/vault/items/mail");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("必须丢弃的保存");
  await scenario(page, "slow");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page
    .getByRole("dialog", { name: "放弃未保存的修改？" })
    .getByRole("button", { name: "放弃修改", exact: true })
    .click();
  await page.clock.fastForward(2000);
  await expect(
    page.getByRole("heading", { name: "个人邮箱", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await scenario(page, "normal");
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "个人邮箱", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("重新编辑后的邮箱");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "重新编辑后的邮箱", exact: true }),
  ).toBeVisible();
});

test("favorites and trash support restore and confirmed permanent deletion", async ({
  page,
}) => {
  await unlock(page, "/vault/items/mail");
  await page.getByRole("button", { name: "取消收藏", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "收藏账号", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "移至回收站" }).click();
  await category(page, "回收站");
  await page.getByRole("link", { name: /^个人邮箱/ }).click();
  await page.getByRole("button", { name: "恢复账号" }).click();
  await expect(page.getByRole("button", { name: "移至回收站" })).toBeVisible();
  await page.getByRole("button", { name: "移至回收站" }).click();
  await category(page, "回收站");
  await page.getByRole("link", { name: /^个人邮箱/ }).click();
  await page.getByRole("button", { name: "永久删除账号" }).click();
  await page
    .getByRole("dialog", { name: "永久删除账号？" })
    .getByRole("button", { name: "永久删除", exact: true })
    .click();
  await expect(page.getByRole("link", { name: /^个人邮箱/ })).toHaveCount(0);
});

test("folder deletion keeps accounts and moves them to uncategorized", async ({
  page,
}) => {
  await unlock(page, "/vault/items/mail");
  const mobile = page.getByLabel("手机分类");
  if (await mobile.isVisible()) await mobile.selectOption("folder:personal");
  await page
    .getByRole("button", { name: "个人 的文件夹操作", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "删除文件夹", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "删除文件夹", exact: true })
    .click();
  await page.getByRole("link", { name: /^个人邮箱/ }).click();
  await expect(
    page.getByRole("definition").filter({ hasText: "未分类" }),
  ).toBeVisible();
});

test("first-time setup requires email verification and recovery-key acknowledgement", async ({
  page,
}) => {
  await page.goto("/vault");
  await page.getByRole("button", { name: "体验首次创建" }).click();
  await page.getByLabel("邮箱地址").fill("intruder@example.net");
  await page.getByRole("button", { name: "发送演示验证码" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("白名单");
  await page.getByLabel("邮箱地址").fill("new@example.com");
  await page.getByRole("button", { name: "发送演示验证码" }).click();
  await scenario(page, "expired-otp");
  await page.getByLabel("邮箱验证码").fill("123456");
  await page.getByRole("button", { name: "验证邮箱", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("过期");
  await scenario(page, "normal");
  await page.getByRole("button", { name: "验证邮箱", exact: true }).click();
  await page.getByLabel("设置主密码").fill("new-demo-master");
  await page.getByLabel("确认主密码", { exact: true }).fill("new-demo-master");
  await page.getByRole("button", { name: "创建演示密码库" }).click();
  await expect(
    page.getByRole("button", { name: "确认并前往解锁" }),
  ).toBeDisabled();
  await page.getByLabel("我已保存恢复密钥").check();
  await page.getByRole("button", { name: "确认并前往解锁" }).click();
  await page.getByLabel("主密码", { exact: true }).fill("new-demo-master");
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(page.getByText("这里还没有账号", { exact: true })).toBeVisible();
  await createRecord(page, "第一条账号");
});

test("forgotten master password recovery preserves the original vault", async ({
  page,
}) => {
  await page.goto("/vault");
  await page.getByRole("button", { name: "忘记主密码？" }).click();
  await page.getByLabel("邮箱验证码").fill("123456");
  await page.getByRole("button", { name: "验证邮箱", exact: true }).click();
  await page.getByLabel("恢复密钥", { exact: true }).fill("WRONG-KEY");
  await page.getByLabel("新主密码", { exact: true }).fill("recovered-master");
  await page
    .getByLabel("确认新主密码", { exact: true })
    .fill("recovered-master");
  await page.getByRole("button", { name: "恢复并重设主密码" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "恢复密钥不正确",
  );
  await page
    .getByLabel("恢复密钥", { exact: true })
    .fill("DEMO-RECOVERY-2026-KEYORA");
  await page.getByRole("button", { name: "恢复并重设主密码" }).click();
  await page.getByLabel("主密码", { exact: true }).fill("recovered-master");
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(page.getByRole("link", { name: /^个人邮箱/ })).toBeVisible();
});

test("backup restoration validates first and keeps current data on write failure", async ({
  page,
}, info) => {
  await unlock(page);
  await category(page, "备份与恢复");
  await page.getByLabel("验证主密码", { exact: true }).fill(MASTER);
  await page.getByLabel("独立备份口令").fill("backup-demo-123");
  const firstDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载当前演示备份" }).click();
  const download = await firstDownload;
  const target = info.outputPath("baseline.json");
  await download.saveAs(target);
  expect(await readFile(target, "utf8")).toContain(
    "UNENCRYPTED_DEMO_DATA_ONLY",
  );
  await category(page, "全部账号");
  await createRecord(page, "恢复前的新增");
  await category(page, "备份与恢复");
  await page.getByLabel("验证主密码", { exact: true }).fill(MASTER);
  await page.getByLabel("独立备份口令").fill("safety-demo-123");
  const safetyDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载当前演示备份" }).click();
  await safetyDownload;
  await page.getByLabel("演示备份文件").setInputFiles(target);
  await page.getByLabel("备份口令", { exact: true }).fill("backup-demo-123");
  await page.getByRole("button", { name: "校验备份" }).click();
  await expect(page.getByRole("region", { name: "备份摘要" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "整体替换密码库" }),
  ).toBeDisabled();
  await page.getByLabel("我已下载并保存当前数据的备份").check();
  await scenario(page, "offline");
  await page.getByRole("button", { name: "整体替换密码库" }).click();
  let dialog = page.getByRole("dialog", { name: "整体替换密码库？" });
  await dialog.getByRole("button", { name: "确认替换", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("断网");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await scenario(page, "normal");
  await page.getByRole("button", { name: "整体替换密码库" }).click();
  dialog = page.getByRole("dialog", { name: "整体替换密码库？" });
  await dialog.getByRole("button", { name: "确认替换", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "备份恢复完成",
  );
  await category(page, "全部账号");
  await expect(page.getByRole("link", { name: /^恢复前的新增/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole("link", { name: /^个人邮箱/ })).toBeVisible();
});

test("corrupt backups cannot replace the vault", async ({ page }) => {
  await unlock(page);
  await category(page, "备份与恢复");
  await page.getByLabel("验证主密码", { exact: true }).fill(MASTER);
  await page.getByLabel("备份口令", { exact: true }).fill("wrong");
  await page.getByLabel("演示备份文件").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("not a valid backup"),
  });
  await page.getByRole("button", { name: "校验备份" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("JSON");
  await expect(
    page.getByRole("button", { name: "整体替换密码库" }),
  ).toHaveCount(0);
  await category(page, "全部账号");
  await expect(page.getByRole("link", { name: /^个人邮箱/ })).toBeVisible();
});

for (const action of [
  { button: "切换", heading: "登录 Keyora" },
  { button: "忘记主密码？", heading: "验证你的邮箱" },
]) {
  test(`leaving a pending unlock via ${action.button} cancels its result`, async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto("/vault");
    await scenario(page, "slow");
    await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
    await page
      .getByRole("button", { name: action.button, exact: true })
      .click();
    await page.clock.fastForward(2000);
    await expect(
      page.getByRole("heading", { name: action.heading, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /^个人邮箱/ })).toHaveCount(0);
  });
}

test("a delayed save cannot survive a lock and drafts are purged", async ({
  page,
}) => {
  await unlock(page, "/vault/items/mail");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("迟到的保存");
  await scenario(page, "slow");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page
    .getByRole("dialog", { name: "放弃未保存的修改？" })
    .getByRole("button", { name: "放弃修改", exact: true })
    .click();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "解锁密码库", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(1800);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await page
    .getByRole("region", { name: "账号详情" })
    .getByRole("button", { name: "编辑账号", exact: true })
    .click();
  await expect(page.getByLabel(/^名称/)).toHaveValue("个人邮箱");
  await expect(page.getByText("迟到的保存", { exact: true })).toHaveCount(0);
});

test("idle timeout and other tabs both lock an unlocked vault", async ({
  page,
  context,
}) => {
  await page.clock.install();
  await unlock(page);
  await page.clock.fastForward(5 * 60_000 + 1000);
  await expect(
    page.getByRole("button", { name: "解锁密码库", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  const second = await context.newPage();
  await unlock(second);
  await second.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "解锁密码库", exact: true }),
  ).toBeVisible();
  await second.close();
});

test("copy failure is explicit and dark theme persists without secret storage", async ({
  page,
}) => {
  await unlock(page, "/vault/items/mail");
  await scenario(page, "copy-failed");
  await page.getByRole("button", { name: "复制密码", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("复制失败");
  await page.getByRole("button", { name: "切换深色主题" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "解锁密码库", exact: true }),
  ).toBeVisible();
  const storage = await page.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage }),
  );
  expect(storage).not.toContain("Demo-mail-only!");
  expect(storage).not.toContain("lin@example.com");
});

test("CSV export reauthenticates and excludes the recycle bin", async ({
  page,
}) => {
  await unlock(page);
  await category(page, "设置与安全");
  await page.getByRole("button", { name: "导出 CSV", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "导出明文 CSV？" });
  await dialog.getByLabel("验证主密码").fill("wrong");
  await dialog.getByRole("button", { name: "确认导出 CSV" }).click();
  await expect(dialog.getByRole("alert")).toContainText("主密码不正确");
  await dialog.getByLabel("验证主密码").fill(MASTER);
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "确认导出 CSV" }).click();
  const download = await pending;
  const path = await download.path();
  expect(path).not.toBeNull();
  if (!path) throw new Error("CSV download is missing.");
  const csv = await readFile(path, "utf8");
  expect(csv).toContain("个人邮箱");
  expect(csv).not.toContain("旧论坛");
});

test("updates the master password and can rotate the recovery path", async ({
  page,
}) => {
  await unlock(page);
  await category(page, "设置与安全");
  await page.getByLabel("当前主密码", { exact: true }).fill(MASTER);
  await page
    .getByLabel("新主密码", { exact: true })
    .fill("changed-demo-master");
  await page
    .getByLabel("确认新主密码", { exact: true })
    .fill("changed-demo-master");
  await page.getByRole("button", { name: "更新主密码", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "解锁密码库", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "主密码不正确",
  );
  await page.getByLabel("主密码", { exact: true }).fill("changed-demo-master");
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await category(page, "设置与安全");
  await page
    .getByRole("button", { name: "重新生成恢复密钥", exact: true })
    .click();
  await page
    .getByLabel("验证主密码", { exact: true })
    .fill("changed-demo-master");
  await expect(
    page.getByRole("button", { name: "确认更新恢复密钥" }),
  ).toBeDisabled();
  await page.getByLabel("我已保存新恢复密钥").check();
  await page.getByRole("button", { name: "确认更新恢复密钥" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "恢复密钥已更新",
  );
});

test("account deletion reauthenticates, confirms and clears the demo", async ({
  page,
}) => {
  await unlock(page);
  await category(page, "设置与安全");
  await page.getByRole("button", { name: "删除演示账户" }).click();
  const dialog = page.getByRole("dialog", { name: "删除演示账户？" });
  await dialog.getByLabel("验证主密码").fill(MASTER);
  await dialog.getByLabel("输入“删除”确认").fill("删除");
  await dialog.getByRole("button", { name: "永久删除账户" }).click();
  await expect(
    page.getByRole("heading", { name: "登录 Keyora" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "发送演示验证码" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "演示账户已删除",
  );
});

test("loading and rate-limit scenarios expose recoverable errors", async ({
  page,
}) => {
  await page.goto("/vault");
  await scenario(page, "load-failed");
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("加载失败");
  await scenario(page, "normal");
  await page.getByRole("button", { name: "体验首次创建" }).click();
  await scenario(page, "rate-limit");
  await page.getByRole("button", { name: "发送演示验证码" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("频繁");
  await scenario(page, "normal");
  await page.getByRole("button", { name: "发送演示验证码" }).click();
  await expect(
    page.getByRole("heading", { name: "验证你的邮箱" }),
  ).toBeVisible();
});

test("copies the password through the browser clipboard", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Clipboard permission automation is verified in Chromium; WebKit covers the failure path.",
  );
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await unlock(page);
  const table = page.getByRole("table", { name: "账号表格" });
  await expect(table.getByText("Demo-mail-only!", { exact: true })).toHaveCount(
    0,
  );
  await table
    .getByRole("button", { name: "复制 个人邮箱 的密码", exact: true })
    .click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("密码已复制");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Demo-mail-only!",
  );
  await expect(table.getByText("Demo-mail-only!", { exact: true })).toHaveCount(
    0,
  );
  await table.getByRole("link", { name: /^个人邮箱/ }).click();
  await expect(
    page.getByRole("button", { name: "复制密码", exact: true }),
  ).toBeVisible();
});

test("keyboard search and dark mobile layouts remain usable", async ({
  page,
}) => {
  await unlock(page);
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "搜索账号" })).toBeFocused();
  await page.keyboard.type("reading");
  await expect(page.getByRole("link", { name: /^阅读清单/ })).toBeVisible();
  await page.getByRole("button", { name: "切换深色主题" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("the simulated second device reads saved records", async ({ page }) => {
  await unlock(page);
  await createRecord(page, "另一设备可读取的账号");
  await page.locator(".scenario-menu summary").click();
  await page.getByRole("link", { name: "查看模拟设备", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "模拟另一设备", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("另一设备可读取的账号", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("此视图不是真实网络同步。", { exact: true }),
  ).toBeVisible();
});

test("logout invalidates the account session in another demo tab", async ({
  page,
  context,
}) => {
  await unlock(page);
  const second = await context.newPage();
  await unlock(second);
  await category(second, "设置与安全");
  await second
    .getByRole("button", { name: "退出所有设备", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "登录 Keyora", exact: true }),
  ).toBeVisible();
  await second.close();
});
