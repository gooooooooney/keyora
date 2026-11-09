import { expect, test } from "@playwright/test";

test("account login stays locked, refresh persists and logout clears the UI", async ({
  page,
}, testInfo) => {
  const reviewRecording = process.env.KEYORA_P04_REVIEW_RECORDING === "1";
  if (reviewRecording) testInfo.setTimeout(60_000);
  const holdForReview = async () => {
    if (reviewRecording) await page.waitForTimeout(10_000);
  };
  let authenticated = false;
  let rejected = true;
  await page.route(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `window.turnstile={render(el,options){setTimeout(()=>options.callback('fictional-token'),0);return 'widget'},remove(){}}`,
      }),
  );
  await page.route("**/api/v1/auth/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("config"))
      return route.fulfill({ json: { siteKey: "fictional-site-key" } });
    if (path.endsWith("get-session"))
      return route.fulfill({
        json: authenticated
          ? { user: { email: "invited@example.com" }, vault: "locked" }
          : null,
      });
    if (path.endsWith("sign-in/email-otp")) {
      if (rejected) {
        rejected = false;
        return route.fulfill({
          status: 400,
          json: { error: { code: "AUTH_400" } },
        });
      }
      authenticated = true;
    }
    if (path.endsWith("revoke-sessions")) authenticated = false;
    return route.fulfill({ json: { success: true } });
  });
  await page.goto("/");
  await page.getByLabel("邮箱", { exact: true }).fill("invited@example.com");
  await expect(page.getByRole("button", { name: "发送验证码" })).toBeEnabled();
  await page.screenshot({
    path: `artifacts/P04/review/${testInfo.project.name}-login.png`,
  });
  await holdForReview();
  await page.getByRole("button", { name: "发送验证码" }).click();
  await page.getByLabel("邮箱验证码").fill("000000");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(page.getByRole("alert")).toContainText("检查验证码");
  await page.screenshot({
    path: `artifacts/P04/review/${testInfo.project.name}-error.png`,
  });
  await holdForReview();
  await page.getByLabel("邮箱验证码").fill("123456");
  await page.getByRole("button", { name: "验证并登录" }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.screenshot({
    path: `artifacts/P04/review/${testInfo.project.name}-locked.png`,
  });
  await holdForReview();
  expect(
    await page.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
    })),
  ).toEqual({ local: {}, session: {} });
  await page.getByRole("button", { name: "退出所有设备" }).click();
  await expect(
    page.getByRole("heading", { name: "登录 Keyora" }),
  ).toBeVisible();
});
