import { expect, test } from "@playwright/test";

test("shows the demo warning on desktop and mobile without horizontal overflow", async ({
  page,
}) => {
  await page.goto("/vault");
  await expect(page.getByText("演示环境，请勿输入真实密码")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "进入演示密码库" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(await page.locator("input").count()).toBe(0);
});

test("unlocks a deep route and clears shown secrets on refresh", async ({
  page,
}) => {
  await page.goto("/vault/items/mail");
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await expect(page.getByRole("region", { name: "账号详情" })).toBeVisible();
  await page.getByRole("button", { name: "显示密码" }).click();
  await expect(page.getByText("Demo-mail-only!")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "进入演示密码库" }),
  ).toBeVisible();
  await expect(page.getByText("Demo-mail-only!")).toHaveCount(0);
  expect(
    await page.evaluate(() => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
    })),
  ).toEqual({ local: [], session: [] });
});

test("resets changed example data and returns to the locked state", async ({
  page,
}) => {
  await page.goto("/vault/items/mail");
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await page.getByRole("button", { name: "移除此示例" }).click();
  await expect(page.getByRole("link", { name: /个人邮箱/ })).toHaveCount(0);
  await page.getByRole("button", { name: "重置演示" }).click();
  await expect(
    page.getByRole("button", { name: "进入演示密码库" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await expect(page.getByRole("link", { name: /个人邮箱/ })).toBeVisible();
});

test("manual lock clears details and masks the password after unlocking again", async ({
  page,
}) => {
  await page.goto("/vault/items/mail");
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await page.getByRole("button", { name: "显示密码" }).click();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(page.getByText("Demo-mail-only!")).toHaveCount(0);
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await expect(page.getByText("Demo-mail-only!")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "显示密码" })).toBeVisible();
});

test("API navigation is JSON, never the SPA fallback", async ({ page }) => {
  const response = await page.goto("/api/missing");
  expect(response?.status()).toBe(404);
  expect(response?.headers()["content-type"]).toContain("application/json");
  await expect(page.locator("body")).toContainText("NOT_FOUND");
});

test("the demo makes no external requests and uses no remote data bindings", async ({
  page,
}) => {
  const unexpected: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).origin !== "http://127.0.0.1:4173")
      unexpected.push(request.url());
  });
  await page.goto("/vault/items/mail");
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await page.getByRole("button", { name: "显示密码" }).click();
  await page.getByRole("button", { name: "重置演示" }).click();
  expect(unexpected).toEqual([]);
});
