import { expect, test } from "@playwright/test";
import fixture from "../../integration/vault/fixtures/encrypted-vaults.json" with {
  type: "json",
};
import { lockedVault } from "./vault-fixture";

test.beforeEach(async ({ context }) => {
  await lockedVault(context);
  await context.route("**/api/v1/auth/get-session", (route) =>
    route.fulfill({
      json: {
        user: { email: "mac-user@example.com", role: "member" },
        vault: "locked",
      },
    }),
  );
});

test("enrolls, unlocks with platform Touch ID authenticator, falls back to master password, and disables cleanly", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Chromium CDP WebAuthn virtual authenticator is required.",
  );

  // Use localhost so WebAuthn has a valid RP domain on local preview server.
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        ctap2Version: "ctap2_1",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );

  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", {
      value: "MacIntel",
      configurable: true,
    });
    Object.defineProperty(navigator, "userAgentData", {
      value: { platform: "macOS" },
      configurable: true,
    });
  });

  await page.goto("http://localhost:4173/vault");
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();

  // Platform biometric detected -> opt-in checkbox shown, no biometric button yet
  const enrollCheckbox = page.getByLabel(
    "解锁后在此浏览器启用触控 ID 快速解锁",
  );
  await expect(enrollCheckbox).toBeVisible();
  await expect(enrollCheckbox).toBeChecked();
  await expect(
    page.getByRole("button", { name: "使用触控 ID 解锁" }),
  ).toHaveCount(0);

  // Unlock once with master password -> automatically binds Touch ID credential
  await page.getByLabel("主密码", { exact: true }).fill(fixture.masterPassword);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "关闭触控 ID" })).toBeVisible();

  // Master password must never persist to localStorage or sessionStorage
  const storedText = await page.evaluate(() =>
    JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
    }),
  );
  expect(storedText).not.toContain(fixture.masterPassword);
  expect(storedText).not.toContain(fixture.vaultKeyHex);

  // Lock vault -> Touch ID button is now the primary unlock option
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  const touchIdButton = page.getByRole("button", { name: "使用触控 ID 解锁" });
  await expect(touchIdButton).toBeVisible();

  // Unlock with Touch ID (without entering master password)
  await touchIdButton.click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();

  // Lock again and simulate failed/cancelled biometric verification -> fall back to master password
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(touchIdButton).toBeVisible();
  await cdp.send("WebAuthn.setUserVerified", {
    authenticatorId,
    isUserVerified: false,
  });
  await touchIdButton.click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await expect(page.getByLabel("主密码", { exact: true })).toBeFocused();

  // Master password fallback still unlocks seamlessly
  await page.getByLabel("主密码", { exact: true }).fill(fixture.masterPassword);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();

  // Manage & disable Touch ID in Account Security
  await page.getByRole("link", { name: "账户安全" }).click();
  await expect(
    page.getByRole("heading", { name: "触控 ID 快速解锁" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关闭触控 ID 解锁" }).click();
  await expect(
    page.getByRole("button", { name: "启用触控 ID 解锁" }),
  ).toBeVisible();

  // Return to vault and lock -> biometric unlock button is gone
  await page.getByRole("link", { name: "密码库", exact: true }).click();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "使用触控 ID 解锁" }),
  ).toHaveCount(0);
  await expect(enrollCheckbox).not.toBeChecked();

  await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
});

test("shows clean master password unlock without biometric controls when platform authenticator is unavailable", async ({
  page,
}) => {
  await page.goto("/vault");
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /使用.+解锁/ })).toHaveCount(0);
  await expect(page.getByLabel("主密码", { exact: true })).toBeVisible();
  await page.getByLabel("主密码", { exact: true }).fill(fixture.masterPassword);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();

  await page.getByRole("link", { name: "账户安全" }).click();
  await expect(page.getByText(/解锁密码库时将使用主密码/)).toBeVisible();
});
