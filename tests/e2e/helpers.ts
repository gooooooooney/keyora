import { expect, type Page } from "@playwright/test";

export const MASTER = "demo-master-2026";
export async function unlock(page: Page, route = "/vault") {
  await page.goto(route);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "新增账号", exact: true }),
  ).toBeVisible();
}
export async function scenario(page: Page, value: string) {
  const menu = page.locator(".scenario-menu");
  if ((await menu.getAttribute("open")) === null)
    await menu.locator("summary").click();
  await page.getByLabel("模拟异常").selectOption(value);
  await menu.locator("summary").click();
}
export async function reset(page: Page) {
  const menu = page.locator(".scenario-menu");
  if ((await menu.getAttribute("open")) === null)
    await menu.locator("summary").click();
  await page.getByRole("button", { name: "重置全部演示数据" }).click();
  await menu.locator("summary").click();
}
export async function category(
  page: Page,
  name: "全部账号" | "收藏" | "回收站" | "备份与恢复" | "设置与安全",
) {
  const mobile = page.getByLabel("手机分类");
  if ((page.viewportSize()?.width ?? 1024) <= 800) {
    const values = {
      全部账号: "all",
      收藏: "favorites",
      回收站: "trash",
      备份与恢复: "backup",
      设置与安全: "settings",
    };
    await mobile.selectOption(values[name]);
  } else {
    const nav = page.getByRole("complementary", { name: "密码库导航" });
    const item =
      name === "备份与恢复" || name === "设置与安全"
        ? nav.getByRole("link", { name })
        : nav.getByRole("button", { name: new RegExp(`^${name}`) });
    await item.click();
  }
}
