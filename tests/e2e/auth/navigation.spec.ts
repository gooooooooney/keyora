import { expect, test } from "@playwright/test";
import { lockedVault } from "./vault-fixture";

test.beforeEach(async ({ context }) => {
  await lockedVault(context);
});

for (const role of ["member", "superadmin"]) {
  test(`${role} opens the shared vault without a password change prompt`, async ({
    page,
  }) => {
    await page.route("**/api/v1/auth/get-session", (route) =>
      route.fulfill({
        json: { user: { email: "person@example.com", role }, vault: "locked" },
      }),
    );
    await page.goto("/");
    await expect(
      page.getByRole("navigation", { name: "主导航" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "密码库已锁定" }),
    ).toBeVisible();
    await expect(page.getByLabel("当前登录密码")).toHaveCount(0);
    await page.getByRole("link", { name: "账户安全" }).click();
    await expect(page).toHaveURL(/\/account\/security$/);
    await expect(page.getByRole("heading", { name: "账户安全" })).toBeVisible();
    await page.getByLabel("当前登录密码").fill("fictional-current-password");
    await page.getByRole("link", { name: "密码库", exact: true }).click();
    await page.getByRole("link", { name: "账户安全" }).click();
    await expect(page.getByLabel("当前登录密码")).toHaveValue("");
  });
}

test("password mismatch is beside confirmation and sends no password change request", async ({
  page,
}, testInfo) => {
  let changes = 0;
  await page.route("**/api/v1/auth/get-session", (route) =>
    route.fulfill({
      json: {
        user: { email: "member@example.com", role: "member" },
        vault: "locked",
      },
    }),
  );
  await page.route("**/api/v1/auth/change-password", (route) => {
    changes++;
    return route.fulfill({ json: { success: true } });
  });
  await page.goto("/account/security");
  await page.getByLabel("当前登录密码").fill("fictional-current-password");
  await page
    .getByLabel("新登录密码", { exact: true })
    .fill("fictional-new-password");
  const confirmation = page.getByLabel("确认新登录密码");
  await confirmation.fill("different-password");
  await expect(confirmation).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toContainText("两次输入的新密码不一致");
  const helpId = await confirmation.getAttribute("aria-describedby");
  expect(helpId).toBeTruthy();
  const inputBox = await confirmation.boundingBox();
  const errorBox = await page.getByRole("alert").boundingBox();
  expect(inputBox).not.toBeNull();
  expect(errorBox).not.toBeNull();
  if (inputBox && errorBox)
    expect(errorBox.y - inputBox.y - inputBox.height).toBeLessThan(40);
  await expect(
    page.getByRole("button", { name: "更新登录密码" }),
  ).toBeDisabled();
  expect(changes).toBe(0);
  await page.screenshot({
    path: `artifacts/P04-navigation/${testInfo.project.name}-mismatch.png`,
    fullPage: true,
  });
  await confirmation.fill("fictional-new-password");
  await expect(confirmation).not.toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "更新登录密码" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "登录密码已更新",
  );
  expect(changes).toBe(1);
});

test("member direct navigation cannot open user management", async ({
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
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "页面不存在" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "用户管理" })).toHaveCount(0);
  await expect(page.getByLabel("受邀用户邮箱")).toHaveCount(0);
});

test("auto lock minutes persist and appear in the vault toolbar", async ({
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
  const minutes = page.getByLabel("闲置锁定分钟数");
  await expect(minutes).toHaveValue("5");
  await minutes.fill("30");
  await page.reload();
  await expect(minutes).toHaveValue("30");
  await page.getByRole("link", { name: "密码库", exact: true }).click();
  const idleSetting = page.getByLabel("闲置锁定时间", { exact: true });
  await expect(idleSetting).toHaveValue("30");
  await expect(
    idleSetting.evaluate(
      (element) =>
        (element as unknown as HTMLSelectElement).selectedOptions[0]
          ?.textContent,
    ),
  ).resolves.toBe("30 分钟（自定义）");
  await page.getByRole("link", { name: "账户安全" }).click();
  await minutes.fill("9999");
  await expect(minutes).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toContainText(
    "请输入 0–1440 之间的整数分钟",
  );
  await minutes.blur();
  await expect(minutes).toHaveValue("30");
});

test("account security and the user workbench fit within the viewport", async ({
  page,
}, info) => {
  await page.route("**/api/v1/auth/get-session", (route) =>
    route.fulfill({
      json: {
        user: { email: "admin@example.com", role: "superadmin" },
        vault: "locked",
      },
    }),
  );
  await page.route("**/api/v1/admin/users", (route) =>
    route.fulfill({ json: { users: [] } }),
  );
  for (const { path, heading, surface } of [
    {
      path: "/account/security",
      heading: "账户安全",
      surface: '[data-slot="card"]',
    },
    {
      path: "/admin/users",
      heading: "受邀用户",
      surface: '[data-slot="table-container"]',
    },
  ]) {
    await page.goto(path);
    const section = page.getByRole("region", { name: heading });
    await expect(section).toBeVisible();
    const panel = section.locator(surface).first();
    await expect(panel).toBeVisible();
    const bounds = await panel.boundingBox();
    if (!bounds) throw new Error("Expected a visible management panel");
    const viewportWidth = await page.evaluate(
      () => document.documentElement.clientWidth,
    );
    expect(
      Math.abs(bounds.x + bounds.width / 2 - viewportWidth / 2),
    ).toBeLessThan(2);
    expect(bounds.x).toBeGreaterThan(0);
    await page.screenshot({
      path: info.outputPath(
        path.endsWith("users") ? "users.png" : "security.png",
      ),
      fullPage: true,
    });
  }
});
