import { expect, test } from "@playwright/test";
import { lockedVault } from "./vault-fixture";

test.beforeEach(async ({ context }) => {
  await lockedVault(context);
});

test("superadmin invites a member, changes their password and keeps the vault locked", async ({
  page,
}, testInfo) => {
  const recording = process.env.KEYORA_P04_REVIEW_RECORDING === "1";
  if (recording) testInfo.setTimeout(60_000);
  const hold = async () => {
    if (recording) await page.waitForTimeout(10_000);
  };
  let authenticated = false;
  let changed = false;
  await page.route("**/api/v1/auth/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("get-session"))
      return route.fulfill({
        json: authenticated
          ? {
              user: {
                email: "admin@example.com",
                role: "superadmin",
                emailVerified: true,
              },
              vault: "locked",
            }
          : null,
      });
    if (path.endsWith("sign-in/email")) {
      const body = route.request().postDataJSON();
      if (body.password !== "fictional-password")
        return route.fulfill({
          status: 401,
          json: {
            error: {
              code: "AUTH_401",
              message: "邮箱或登录密码不正确，请重试。",
            },
          },
        });
      authenticated = true;
    }
    if (path.endsWith("admin/invite"))
      return route.fulfill({
        status: 201,
        json: {
          email: "member@example.com",
          emailSent: false,
          emailError: "邮件服务暂未配置",
        },
      });
    if (path.endsWith("admin/invite/resend"))
      return route.fulfill({
        json: { email: "member@example.com", emailSent: true },
      });
    if (path.endsWith("change-password")) changed = true;
    if (path.endsWith("revoke-sessions")) authenticated = false;
    return route.fulfill({ json: { success: true } });
  });
  await page.goto("/");
  await page.getByLabel("邮箱", { exact: true }).fill("admin@example.com");
  await page.getByLabel("登录密码", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("密码不正确");
  await page.screenshot({
    path: `artifacts/P04-navigation/${testInfo.project.name}-error.png`,
  });
  await hold();
  await page.getByLabel("登录密码", { exact: true }).fill("fictional-password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "用户管理" }).click();
  await page.getByLabel("受邀用户邮箱").fill("member@example.com");
  await page.getByRole("button", { name: "发送邀请邮件" }).click();
  await expect(page.getByRole("status")).toContainText("已创建");
  await expect(page.getByRole("status")).toContainText(
    "邀请邮件发送失败（邮件服务暂未配置）",
  );
  await page.screenshot({
    path: `artifacts/P04-navigation/${testInfo.project.name}-invitation.png`,
    fullPage: true,
  });
  await hold();
  await page.getByRole("button", { name: "重试发送邀请邮件" }).click();
  await expect(page.getByRole("status")).toContainText(
    "已向 member@example.com 重新发送邀请邮件",
  );
  await page.getByRole("link", { name: "账户安全" }).click();
  await page.getByLabel("当前登录密码").fill("fictional-password");
  await page
    .getByLabel("新登录密码", { exact: true })
    .fill("fictional-updated-password");
  await page.getByLabel("确认新登录密码").fill("fictional-updated-password");
  await page.getByRole("button", { name: "更新登录密码" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "登录密码已更新",
  );
  expect(changed).toBe(true);
  await expect(page.getByLabel("当前登录密码")).toHaveValue("");
  await page.screenshot({
    path: `artifacts/P04-navigation/${testInfo.project.name}-locked.png`,
    fullPage: true,
  });
  await hold();
  expect(
    await page.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
    })),
  ).toEqual({
    local: { "keyora-idle-minutes": "5", "keyora-theme": "light" },
    session: {},
  });
  await page.getByRole("button", { name: "退出所有设备" }).click();
  await expect(
    page.getByRole("heading", { name: "登录 Keyora" }),
  ).toBeVisible();
});

test("members can change passwords and cannot see administrator controls", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/get-session", (route) =>
    route.fulfill({
      json: {
        user: { email: "member@example.com", role: "member" },
        vault: "locked",
      },
    }),
  );
  await page.goto("/account/security");
  await expect(
    page.getByRole("heading", { name: "修改登录密码" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "邀请用户" })).toHaveCount(0);
  await page.getByLabel("当前登录密码").fill("fictional-password");
  await page
    .getByLabel("新登录密码", { exact: true })
    .fill("fictional-new-password");
  await page.getByLabel("确认新登录密码").fill("different-password");
  await expect(
    page.getByRole("button", { name: "更新登录密码" }),
  ).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText("两次输入的新密码不一致");
});
