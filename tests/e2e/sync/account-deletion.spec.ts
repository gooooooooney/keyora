import { accountIdSchema } from "../../../src/core/crypto/protocol";
import { cleanPendingAccountDeletions } from "../../../src/worker/db/account-deletion";
import { p05Master, p05Origin } from "./environment";
import {
  createRecord,
  expect,
  login,
  otherDevice,
  setup,
  snapshot,
  test,
  withDatabase,
} from "./helpers";

test("account deletion revokes sessions before cleanup and retries without restoring retired data", async ({
  page,
  browser,
  member,
}) => {
  await setup(page, member);
  await createRecord(page, {
    name: "待删除的虚构账号",
    password: "fictional-account-delete-marker",
  });
  const original = await snapshot(page);
  if (!original) throw new Error("Missing fixture vault.");
  const accountId = await withDatabase(async (db) => {
    const account = await db
      .prepare("SELECT id FROM auth_user WHERE email = ?")
      .bind(member.email)
      .first<{ id: string }>();
    const id = accountIdSchema.parse(account?.id);
    for (const state of ["uploading", "retired"]) {
      const generationId = crypto.randomUUID();
      await db.batch([
        db
          .prepare(
            "INSERT INTO generations(vault_id,generation_id,state,created_at) VALUES(?,?,?,?)",
          )
          .bind(original.vaultId, generationId, state, Date.now()),
        db
          .prepare(
            "INSERT INTO vault_objects(vault_id,generation_id,object_id,kind,object_revision,nonce,ciphertext) SELECT vault_id,?,object_id,kind,object_revision,nonce,ciphertext FROM vault_objects WHERE vault_id=? AND generation_id=?",
          )
          .bind(generationId, original.vaultId, original.generationId),
      ]);
    }
    await db
      .prepare(
        "CREATE TRIGGER test_account_cleanup_failure BEFORE DELETE ON generations BEGIN SELECT RAISE(ABORT, 'fixture cleanup interruption'); END",
      )
      .run();
    await db
      .prepare(
        "INSERT INTO restore_chunks(vault_id,generation_id,chunk_id,digest,object_count,staging_revision) SELECT vault_id,generation_id,'fixture',?,1,1 FROM generations WHERE vault_id=? AND state='uploading'",
      )
      .bind("0".repeat(64), original.vaultId)
      .run();
    await db
      .prepare(
        "INSERT INTO one_time_credentials(credential_id,account_id,expires_at) VALUES(?,?,?)",
      )
      .bind(crypto.randomUUID(), id, Date.now() + 300_000)
      .run();
    return id;
  });
  const device = await otherDevice(browser, page, member);
  try {
    const invalidScope = await page.request.delete("/api/v1/account", {
      headers: { Origin: p05Origin },
      data: { accountPassword: member.password, expectedVault: null },
    });
    expect(invalidScope.status()).toBe(409);

    await page.getByRole("button", { name: "删除账户", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "永久删除账户" });
    await expect(dialog.getByText(/所有设备会退出登录/)).toBeVisible();
    const master = dialog.getByLabel("验证主密码");
    const password = dialog.getByLabel("当前账户登录密码");
    const confirmation = dialog.getByLabel("输入「删除账户」以确认");
    const submit = dialog.getByRole("button", { name: "永久删除账户" });
    await confirmation.fill("删除账户");
    await master.fill(member.password);
    await password.fill(member.password);
    await submit.click();
    await expect(dialog.getByRole("alert")).toContainText("主密码不正确");
    expect(await snapshot(page)).toEqual(original);

    await master.fill(p05Master);
    await password.fill("incorrect-fictional-login-password");
    await submit.click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "请核对当前账户的登录密码。",
    );
    expect(await snapshot(page)).toEqual(original);

    await master.fill(p05Master);
    await password.fill(member.password);
    const request = page.waitForRequest(
      (item) =>
        item.method() === "DELETE" && item.url().endsWith("/api/v1/account"),
    );
    await submit.click();
    const sent = await request;
    expect(sent.postData()).not.toContain(p05Master);
    expect(sent.postData()).not.toContain("fictional-account-delete-marker");
    await expect(
      page.getByRole("heading", { name: "登录 Keyora" }),
    ).toBeVisible();

    await expect(page.getByRole("status")).toContainText("账户已停用");
    expect((await device.page.request.get("/api/v1/vault")).status()).toBe(401);
    expect(
      await (await device.page.request.get("/api/v1/auth/get-session")).json(),
    ).toBeNull();
    await withDatabase(async (db) => {
      const marker = () =>
        db
          .prepare("SELECT * FROM account_deletions WHERE account_id=?")
          .bind(accountId)
          .first();
      const generations = () =>
        db
          .prepare("SELECT COUNT(*) AS total FROM generations WHERE vault_id=?")
          .bind(original.vaultId)
          .first("total");
      expect(await marker()).toMatchObject({ completed_at: null });
      expect(await generations()).toBe(3);
      expect(
        await db
          .prepare("SELECT COUNT(*) AS total FROM auth_session WHERE userId=?")
          .bind(accountId)
          .first("total"),
      ).toBe(0);
      await db.prepare("DROP TRIGGER test_account_cleanup_failure").run();
      await cleanPendingAccountDeletions(db);
      const cleaned = await marker();
      expect(cleaned).toMatchObject({ completed_at: expect.any(Number) });
      expect(await generations()).toBe(0);
      for (const table of [
        "vault_objects",
        "vault_key_envelopes",
        "restore_chunks",
      ]) {
        expect(
          await db
            .prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE vault_id=?`)
            .bind(original.vaultId)
            .first("total"),
        ).toBe(0);
      }
      expect(
        await db
          .prepare("SELECT id FROM auth_user WHERE id=?")
          .bind(accountId)
          .first(),
      ).toBeNull();
      expect(
        await db
          .prepare(
            "SELECT account_id FROM mutation_receipts WHERE account_id=?",
          )
          .bind(accountId)
          .first(),
      ).toBeNull();
      expect(
        await db
          .prepare(
            "SELECT account_id FROM one_time_credentials WHERE account_id=?",
          )
          .bind(accountId)
          .first(),
      ).toBeNull();
      await cleanPendingAccountDeletions(db);
      expect(await marker()).toEqual(cleaned);
    });
    expect((await device.page.request.get("/api/v1/vault")).status()).toBe(401);
  } finally {
    await device.context.close();
  }
});

test("an account with no vault can be deleted with the login password", async ({
  page,
  member,
}) => {
  await login(page, member);
  await expect(page.getByRole("heading", { name: "创建密码库" })).toBeVisible();
  await page.getByRole("button", { name: "删除账户", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "永久删除账户" });
  await expect(dialog.getByLabel("验证主密码")).toHaveCount(0);
  await dialog.getByLabel("当前账户登录密码").fill(member.password);
  await dialog.getByLabel("输入「删除账户」以确认").fill("删除账户");
  await dialog.getByRole("button", { name: "永久删除账户" }).click();
  await expect(
    page.getByRole("heading", { name: "登录 Keyora" }),
  ).toBeVisible();
});
