import type { Page } from "@playwright/test";
import { unwrapVaultKey } from "../../../src/core/crypto/vault";
import { p05Master, p05Origin } from "./environment";
import {
  createRecord,
  expect,
  login,
  selectRecord,
  setup,
  snapshot,
  test,
} from "./helpers";

const nextMaster = "fictional-recovered-vault-master";
const rotatedMaster = "fictional-updated-vault-master";

function keyDialog(page: Page, recovery = true) {
  return page.getByRole("dialog", {
    name: recovery ? "重设主密码" : "更新主密码与恢复密钥",
  });
}
async function prepare(
  page: Page,
  secret: string,
  master: string,
  recovery = true,
) {
  const dialog = keyDialog(page, recovery);
  await dialog.getByLabel(recovery ? "原恢复密钥" : "当前主密码").fill(secret);
  await dialog.getByLabel("新主密码", { exact: true }).fill(master);
  await dialog.getByLabel("确认新主密码", { exact: true }).fill(master);
  await dialog.getByRole("button", { name: "生成新恢复密钥" }).click();
}
async function confirm(page: Page, password: string, recovery = true) {
  const dialog = keyDialog(page, recovery);
  const key = await dialog
    .getByLabel("新恢复密钥", { exact: true })
    .inputValue();
  expect(key).toHaveLength(43);
  await dialog.getByLabel("我已保存新恢复密钥").check();
  await dialog.getByLabel("新恢复密钥末尾 8 个字符").fill(key.slice(-8));
  await dialog.getByLabel("当前账户登录密码").fill(password);
  await dialog.getByRole("button", { name: "确认更新密钥" }).click();
  return key;
}

test("recovers the vault with account reauthentication and rejects an older key revision", async ({
  page,
  browser,
  member,
}, info) => {
  const recovery = await setup(page, member);
  await createRecord(page, {
    name: "可恢复的虚构账号",
    password: "fictional-recovery-record-password",
  });
  const original = await snapshot(page);
  if (!original) throw new Error("Missing fixture vault.");
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await page.getByRole("button", { name: "忘记主密码？" }).click();
  await prepare(page, "incorrect-fictional-recovery-key", nextMaster);
  await expect(keyDialog(page).getByRole("alert")).toHaveText(
    "恢复密钥不正确。",
  );
  expect(await snapshot(page)).toEqual(original);
  await prepare(page, recovery, nextMaster);
  await expect(
    keyDialog(page).getByLabel("新恢复密钥", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("recovery-confirmation.png") });

  const staleContext = await browser.newContext({
    baseURL: p05Origin,
    ignoreHTTPSErrors: true,
  });
  const stale = await staleContext.newPage();
  try {
    await login(stale, member);
    await stale.getByRole("button", { name: "忘记主密码？" }).click();
    await prepare(stale, recovery, "fictional-stale-recovered-password");
    await expect(
      keyDialog(stale).getByLabel("新恢复密钥", { exact: true }),
    ).toBeVisible();
    await confirm(page, "wrong-fictional-account-password");
    await expect(keyDialog(page).getByRole("alert")).toHaveText(
      "请核对当前账户的登录密码。",
    );
    expect(await snapshot(page)).toEqual(original);

    const sends: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "PUT" &&
        request.url().endsWith("/api/v1/vault/keys")
      )
        sends.push(request.postData() ?? "");
    });
    await page.context().route(
      "**/api/v1/vault/keys",
      async (route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort("failed");
      },
      { times: 1 },
    );
    const receipt = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/vault/requests/") &&
        response.status() === 200,
    );
    const nextRecovery = await confirm(page, member.password);
    await receipt;
    await expect(keyDialog(page)).toHaveCount(0);
    expect(nextRecovery).not.toBe(recovery);
    expect(sends).toHaveLength(1);
    for (const secret of [
      nextMaster,
      recovery,
      nextRecovery,
      "fictional-recovery-record-password",
    ]) {
      expect(sends[0]).not.toContain(secret);
    }
    const recovered = await snapshot(page);
    expect(recovered?.keyRevision).toBe(original.keyRevision + 1);
    expect(recovered?.objects).toEqual(original.objects);
    expect(recovered?.vaultRevision).toBe(original.vaultRevision);

    if (!recovered) throw new Error("Missing recovered vault.");
    const originalKey = await unwrapVaultKey(
      recovery,
      original.recoveryEnvelope,
    );
    const recoveredKey = await unwrapVaultKey(
      nextRecovery,
      recovered.recoveryEnvelope,
    );
    try {
      expect(recoveredKey).toEqual(originalKey);
    } finally {
      originalKey.fill(0);
      recoveredKey.fill(0);
    }

    await confirm(stale, member.password);
    await expect(keyDialog(stale).getByRole("alert")).toContainText(
      "密码库已有更新",
    );
    expect(await snapshot(page)).toEqual(recovered);
    await prepare(stale, recovery, "fictional-obsolete-key-attempt");
    await expect(keyDialog(stale).getByRole("alert")).toHaveText(
      "恢复密钥不正确。",
    );
  } finally {
    await staleContext.close();
  }

  async function unlockWith(password: string) {
    await page.getByLabel("主密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  }
  await unlockWith(p05Master);
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "主密码不正确",
  );
  await unlockWith(nextMaster);
  await selectRecord(page, "可恢复的虚构账号");

  await page.getByRole("button", { name: "密钥设置" }).click();
  await prepare(page, nextMaster, rotatedMaster, false);
  await confirm(page, member.password, false);
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await unlockWith(rotatedMaster);
  await selectRecord(page, "可恢复的虚构账号");
  const rotated = await snapshot(page);
  expect(rotated?.keyRevision).toBe(original.keyRevision + 2);
  expect(rotated?.objects).toEqual(original.objects);
  expect(rotated?.generationId).toBe(original.generationId);
});
