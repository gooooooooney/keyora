import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const directory = "artifacts/P02/review";
const base = "http://127.0.0.1:4173";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    recordVideo: { dir: directory, size: { width: 1440, height: 1000 } },
  });
  const page = await context.newPage();
  await page.goto(`${base}/vault`);
  await page.screenshot({ path: `${directory}/unlock.png`, fullPage: true });
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await page.getByRole("link", { name: /^个人邮箱/ }).click();
  await page.screenshot({
    path: `${directory}/desktop-light.png`,
    fullPage: true,
  });
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: "切换深色主题" }).click();
  await page.screenshot({
    path: `${directory}/desktop-dark.png`,
    fullPage: true,
  });
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "切换浅色主题" }).click();
  await page.getByRole("button", { name: "新增账号", exact: true }).click();
  await page.getByLabel(/^名称/).fill("演示新账号");
  await page
    .getByLabel("用户名或邮箱", { exact: true })
    .fill("new@example.com");
  await page.getByLabel(/^密码 \*/).fill("Demo-not-a-real-secret!");
  await page
    .getByLabel("备注", { exact: true })
    .fill("断网时保留草稿，恢复后继续保存。");
  await page.screenshot({ path: `${directory}/editor.png`, fullPage: true });
  await page.waitForTimeout(2500);
  await page.locator(".scenario-menu summary").click();
  await page.getByLabel("模拟异常").selectOption("offline");
  await page.locator(".scenario-menu summary").click();
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("断网");
  await page.screenshot({
    path: `${directory}/offline-draft.png`,
    fullPage: true,
  });
  await page.waitForTimeout(3500);
  await page.locator(".scenario-menu summary").click();
  await page.getByLabel("模拟异常").selectOption("normal");
  await page.locator(".scenario-menu summary").click();
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "演示新账号", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page
    .getByLabel("备注", { exact: true })
    .fill("我的修改，等待冲突核对。");
  await page.locator(".scenario-menu summary").click();
  await page.getByLabel("模拟异常").selectOption("conflict");
  await page.locator(".scenario-menu summary").click();
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(page.getByRole("region", { name: "版本冲突" })).toBeVisible();
  await page.screenshot({ path: `${directory}/conflict.png`, fullPage: true });
  await page.waitForTimeout(3500);
  await page.getByRole("button", { name: "保留我的修改", exact: true }).click();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "解锁密码库", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(3000);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await page.getByRole("link", { name: "备份与恢复", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "备份与恢复", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: `${directory}/backup.png`, fullPage: true });
  await page.waitForTimeout(3500);
  await page.getByRole("link", { name: "设置与安全", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "设置与安全", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: `${directory}/settings.png`, fullPage: true });
  await page.waitForTimeout(3500);
  const video = page.video();
  await context.close();
  if (!video) throw new Error("Missing review video.");
  await video.saveAs(`${directory}/flow.webm`);

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
  });
  const screen = await mobile.newPage();
  await screen.goto(`${base}/vault`);
  await screen.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(screen.getByRole("link", { name: /^个人邮箱/ })).toBeVisible();
  await screen.screenshot({
    path: `${directory}/mobile-list.png`,
    fullPage: true,
  });
  await screen.getByRole("link", { name: /^个人邮箱/ }).click();
  await expect(screen.getByRole("region", { name: "账号详情" })).toBeVisible();
  await screen.screenshot({
    path: `${directory}/mobile-detail.png`,
    fullPage: true,
  });
  await screen.getByRole("button", { name: "切换深色主题" }).click();
  await screen.screenshot({
    path: `${directory}/mobile-dark.png`,
    fullPage: true,
  });
  await mobile.close();
} finally {
  await browser.close();
}
