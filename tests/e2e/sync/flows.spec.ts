import { hashPassword } from "better-auth/crypto";
import { invitationResultSchema } from "../../../src/contracts/auth";
import { objectBatchSchema } from "../../../src/contracts/vault";
import { objectIdSchema } from "../../../src/core/crypto/protocol";
import { p05Admin, p05Master, p05Origin } from "./environment";
import {
  assertNoPersistentSecrets,
  category,
  createRecord,
  evidence,
  expect,
  fillRecord,
  login,
  otherDevice,
  refresh,
  saveRecord,
  seedRecords,
  selectRecord,
  setup,
  snapshot,
  test,
  unlock,
  withDatabase,
} from "./helpers";

const secret = "fictional-browser-record-secret-marker";

test("setup requires saved recovery confirmation and stores only real ciphertext", async ({
  page,
  member,
}, info) => {
  const sent: string[] = [];
  let creates = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.postData() ?? "");
    if (
      new URL(request.url()).pathname === "/api/v1/vault" &&
      request.method() === "POST"
    )
      creates++;
  });
  await login(page, member);
  await expect(page.getByRole("heading", { name: "创建密码库" })).toBeVisible();
  await evidence(page, info.project.name, "setup");
  await page.getByLabel("主密码", { exact: true }).fill(p05Master);
  await page
    .getByLabel("确认主密码", { exact: true })
    .fill(`${p05Master}-mismatch`);
  await expect(
    page.getByRole("button", { name: "生成恢复密钥", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("确认主密码", { exact: true }).fill(p05Master);
  await page.getByRole("button", { name: "生成恢复密钥", exact: true }).click();
  const recovery = page.getByLabel("恢复密钥", { exact: true });
  await expect(recovery).toBeVisible();
  const phrase = await recovery.inputValue();
  expect(creates).toBe(0);
  expect(await snapshot(page)).toBeNull();
  await expect(
    page.getByRole("button", { name: "确认保存并创建密码库", exact: true }),
  ).toBeDisabled();
  await evidence(page, info.project.name, "recovery-confirmation");
  await page.getByLabel("我已在其他安全位置保存恢复密钥").check();
  await page
    .getByLabel("恢复密钥末尾 8 个字符", { exact: true })
    .fill(phrase.slice(-8));
  await page
    .getByRole("button", { name: "确认保存并创建密码库", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();
  expect(creates).toBe(1);
  await expect(recovery).toHaveCount(0);
  await evidence(page, info.project.name, "empty");
  await createRecord(page, {
    name: "虚构中文账号",
    username: "fictional-private-user",
    password: secret,
    notes: "fictional-private-notes",
  });
  await selectRecord(page, "虚构中文账号");
  await evidence(page, info.project.name, "detail");
  await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "显示密码", exact: true }).click();
  await expect(page.getByText(secret, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "隐藏密码", exact: true }).click();
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await evidence(page, info.project.name, "editor");
  await page.getByText("生成随机密码", { exact: true }).click();
  await page.getByLabel("密码长度", { exact: true }).fill("28");
  await page.getByRole("button", { name: "生成密码", exact: true }).click();
  expect(
    (await page.getByLabel("账号密码", { exact: true }).inputValue()).length,
  ).toBe(28);
  await page.getByLabel("账号密码", { exact: true }).fill(secret);
  await saveRecord(page);
  const stored = await withDatabase(async (db) => {
    const objects = await db
      .prepare(
        "SELECT o.* FROM vault_objects o JOIN vaults v ON v.vault_id=o.vault_id JOIN auth_user u ON u.id=v.account_id WHERE u.email=?",
      )
      .bind(member.email)
      .all();
    const envelopes = await db
      .prepare(
        "SELECT e.* FROM vault_key_envelopes e JOIN vaults v ON v.vault_id=e.vault_id JOIN auth_user u ON u.id=v.account_id WHERE u.email=?",
      )
      .bind(member.email)
      .all();
    return JSON.stringify([objects.results, envelopes.results]);
  });
  for (const marker of [
    p05Master,
    phrase,
    secret,
    "fictional-private-user",
    "fictional-private-notes",
    "虚构中文账号",
  ]) {
    expect(sent.join("\n")).not.toContain(marker);
    expect(stored).not.toContain(marker);
  }
  await assertNoPersistentSecrets(page.context(), [
    p05Master,
    phrase,
    secret,
    "fictional-private-user",
    "fictional-private-notes",
  ]);
  await page.getByRole("button", { name: "切换深色主题", exact: true }).click();
  await evidence(page, info.project.name, "dark-library");
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await expect(page.getByText("虚构中文账号", { exact: true })).toHaveCount(0);
  await evidence(page, info.project.name, "locked");
  await page.getByLabel("主密码", { exact: true }).fill(member.password);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await expect(
    page.getByText("主密码不正确，或密码库内容已损坏。", { exact: true }),
  ).toBeVisible();
  await unlock(page);
  await selectRecord(page, "虚构中文账号");
});

for (const trigger of ["focus", "timer"] as const) {
  test(`background sync on ${trigger} keeps the focused draft editable`, async ({
    page,
    member,
  }) => {
    if (trigger === "timer") await page.clock.install();
    await setup(page, member);
    await page
      .getByRole("button", { name: "新增账号", exact: true })
      .first()
      .click();
    const name = page.getByLabel("名称", { exact: true });
    await name.fill("刷新期间编辑");
    await name.focus();
    let release = () => {};
    let requested = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = new Promise<void>((resolve) => {
      requested = resolve;
    });
    await page.context().route("**/api/v1/vault", async (route) => {
      if (route.request().method() === "GET") {
        requested();
        await held;
      }
      await route.continue();
    });
    try {
      if (trigger === "timer") await page.clock.fastForward(31_000);
      else await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await started;
      await expect(name).toBeEnabled({ timeout: 2000 });
      await expect(name).toBeFocused();
      await page.keyboard.type(" OK");
      await expect(name).toHaveValue("刷新期间编辑 OK");
    } finally {
      release();
    }
  });
}

test("two devices keep the editor base through refresh and require an explicit conflict decision", async ({
  page,
  browser,
  member,
}, info) => {
  await setup(page, member);
  await createRecord(page, { name: "设备冲突账号", password: secret });
  const device = await otherDevice(browser, page, member);
  try {
    await selectRecord(page, "设备冲突账号");
    await page.getByRole("button", { name: "编辑账号", exact: true }).click();
    await page.getByLabel("名称", { exact: true }).fill("我的未提交名称");
    await selectRecord(device.page, "设备冲突账号");
    await device.page
      .getByRole("button", { name: "编辑账号", exact: true })
      .click();
    await device.page
      .getByLabel("名称", { exact: true })
      .fill("另一设备已保存");
    await saveRecord(device.page);
    // 编辑器打开时页头按钮不可达，改用焦点触发的后台同步感知远端变化
    const synced = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === "/api/v1/vault" &&
        item.request().method() === "GET",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    expect((await synced).status()).toBe(200);
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "我的未提交名称",
    );
    await expect(
      page.getByRole("region", { name: "修改冲突", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "保存账号", exact: true }),
    ).toBeDisabled();
    await expect(
      page
        .getByRole("region", { name: "修改冲突", exact: true })
        .getByText("另一设备已保存", { exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "我的未提交名称",
    );
    await evidence(page, info.project.name, "conflict");
    const before = await snapshot(page);
    await page
      .getByRole("button", { name: "保留我的修改", exact: true })
      .click();
    expect((await snapshot(page))?.vaultRevision).toBe(before?.vaultRevision);
    await saveRecord(page);
    await refresh(device.page);
    await selectRecord(device.page, "我的未提交名称");
    await expect(
      device.page.getByRole("heading", { name: "我的未提交名称", exact: true }),
    ).toBeVisible();
  } finally {
    await device.context.close();
  }
});

test("a committed response loss retains one encrypted command and one server write", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  const bodies: string[] = [];
  let dropped = false;
  await page.context().route("**/api/v1/vault/batches", async (route) => {
    bodies.push(route.request().postData() ?? "");
    const response = await route.fetch();
    if (!dropped && response.status() === 200) {
      dropped = true;
      await route.abort("failed");
    } else await route.fulfill({ response });
  });
  await page
    .getByRole("button", { name: "新增账号", exact: true })
    .first()
    .click();
  await fillRecord(page, { name: "响应丢失账号", password: secret });
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重试原请求", exact: true }),
  ).toBeVisible();
  const committed = await snapshot(page);
  expect(committed?.objects).toHaveLength(1);
  expect(committed?.vaultRevision).toBe(1);
  await evidence(page, info.project.name, "unknown-save");
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重试原请求", exact: true }),
  ).toHaveCount(0);
  expect((await snapshot(page))?.vaultRevision).toBe(1);
  expect(bodies.length).toBeGreaterThanOrEqual(1);
  for (const body of bodies) expect(body).toBe(bodies[0]);
  const command = objectBatchSchema.parse(JSON.parse(bodies[0]));
  const count = await withDatabase(async (db) =>
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM mutation_receipts r JOIN auth_user u ON u.id=r.account_id WHERE u.email=? AND r.request_id=?",
      )
      .bind(member.email, command.requestId)
      .first<{ count: number }>(),
  );
  expect(count?.count).toBe(1);
  await selectRecord(page, "响应丢失账号");
  await page.context().unroute("**/api/v1/vault/batches");
  const retryBodies: string[] = [];
  let disconnected = false;
  await page.context().route("**/api/v1/vault/batches", async (route) => {
    retryBodies.push(route.request().postData() ?? "");
    if (!disconnected) {
      disconnected = true;
      await route.abort("failed");
    } else await route.fulfill({ response: await route.fetch() });
  });
  await page
    .getByRole("button", { name: "新增账号", exact: true })
    .first()
    .click();
  await fillRecord(page, { name: "同一请求重试账号", password: secret });
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重试原请求", exact: true }),
  ).toBeVisible();
  const original = objectBatchSchema.parse(JSON.parse(retryBodies[0]));
  expect(
    (
      await page.request.get(`/api/v1/vault/requests/${original.requestId}`)
    ).status(),
  ).toBe(404);
  await page.getByRole("button", { name: "重试原请求", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重试原请求", exact: true }),
  ).toHaveCount(0);
  expect(retryBodies).toHaveLength(2);
  expect(retryBodies[1]).toBe(retryBodies[0]);
  expect((await snapshot(page))?.vaultRevision).toBe(2);
  expect((await snapshot(page))?.objects).toHaveLength(2);
});

test("offline and failed focus checks preserve a draft until lock clears it", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  await createRecord(page, { name: "断网账号", password: secret });
  await selectRecord(page, "断网账号");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("断网时的秘密草稿");
  await page
    .context()
    .route("**/api/v1/auth/get-session", (route) => route.abort("failed"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
    "断网时的秘密草稿",
  );
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重试原请求", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
    "断网时的秘密草稿",
  );
  await evidence(page, info.project.name, "offline-draft");
  await page.getByRole("button", { name: "取消编辑", exact: true }).click();
  await page
    .getByRole("dialog", { name: "放弃未保存的修改？" })
    .getByRole("button", { name: "放弃修改", exact: true })
    .click();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await expect(page.getByLabel("名称", { exact: true })).toHaveCount(0);
  await page.context().setOffline(false);
  await page.context().unroute("**/api/v1/auth/get-session");
  await unlock(page);
  await selectRecord(page, "断网账号");
  await expect(page.getByText("断网时的秘密草稿", { exact: true })).toHaveCount(
    0,
  );
});

test("a delayed real decryption reply cannot reopen the vault after manual lock", async ({
  page,
  member,
}, info) => {
  await page.addInitScript(`(() => {
    const NativeWorker = window.Worker;
    let hold = false;
    window.addEventListener("p05-hold-next-open", () => { hold = true; });
    window.Worker = class extends NativeWorker {
      addEventListener(type, listener, options) {
        if (type !== "message" || !listener) return super.addEventListener(type, listener, options);
        return super.addEventListener(type, (event) => {
          const deliver = () => typeof listener === "function" ? listener.call(this, event) : listener.handleEvent(event);
          if (hold && event.data?.kind === "result" && event.data.view?.kind === "open") {
            hold = false;
            setTimeout(deliver, 700);
            window.dispatchEvent(new Event("p05-real-open-ready"));
          } else deliver();
        }, options);
      }
    };
  })();`);
  await setup(page, member);
  await createRecord(page, { name: "迟到解密的秘密账号", password: secret });
  await page.evaluate(() =>
    window.dispatchEvent(new Event("p05-hold-next-open")),
  );
  const ready = page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        window.addEventListener("p05-real-open-ready", () => resolve(), {
          once: true,
        }),
      ),
  );
  await page.getByRole("button", { name: "刷新密码库", exact: true }).click();
  await ready;
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.waitForTimeout(900);
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await expect(
    page.getByText("迟到解密的秘密账号", { exact: true }),
  ).toHaveCount(0);
  await evidence(page, info.project.name, "late-reply-locked");
});

test("folders and trash restore, permanently delete and clean expired records", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  const seeded = await seedRecords(page, 2, { folder: true });
  await refresh(page);
  await selectRecord(page, seeded.records[0].name);
  await page
    .getByRole("button", { name: "虚构批量文件夹 的文件夹操作", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "删除文件夹", exact: true }).click();
  const folderDialog = page.getByRole("dialog");
  await folderDialog
    .getByRole("button", { name: "删除文件夹", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await snapshot(page);
  expect(
    after?.objects.filter((object) => object.kind === "folder"),
  ).toHaveLength(0);
  await page.getByRole("button", { name: "删除账号", exact: true }).click();
  await category(page, "trash");
  await selectRecord(page, seeded.records[0].name);
  await expect(page.getByText(/剩余.*天/)).toBeVisible();
  await evidence(page, info.project.name, "trash");
  await page.getByRole("button", { name: "恢复账号", exact: true }).click();
  await category(page, "all");
  await selectRecord(page, seeded.records[0].name);
  await page.getByRole("button", { name: "删除账号", exact: true }).click();
  await category(page, "trash");
  await selectRecord(page, seeded.records[0].name);
  await page.getByRole("button", { name: "永久删除", exact: true }).click();
  const purgeDialog = page.getByRole("dialog");
  await purgeDialog
    .getByRole("button", { name: "永久删除", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await snapshot(page))?.objects).toHaveLength(1);
  const current = await snapshot(page);
  if (!current) throw new Error("Expected a vault after purge.");
  const removed = objectBatchSchema.parse({
    requestId: crypto.randomUUID(),
    vaultId: current.vaultId,
    generationId: current.generationId,
    expectedVaultRevision: current.vaultRevision,
    expectedKeyRevision: current.keyRevision,
    changes: current.objects.map((object) => ({
      kind: "delete",
      objectId: object.objectId,
      objectKind: object.kind,
      expectedObjectRevision: object.revision,
    })),
  });
  expect(
    (
      await page.request.post("/api/v1/vault/batches", {
        headers: { Origin: p05Origin },
        data: removed,
      })
    ).status(),
  ).toBe(200);
  await seedRecords(page, 1, { expired: true });
  await refresh(page);
  const cleaned = await snapshot(page);
  expect(cleaned?.objects).toHaveLength(0);
  await refresh(page);
  expect((await snapshot(page))?.vaultRevision).toBe(cleaned?.vaultRevision);
});

test("navigation, reload, cross-tab, idle and session revocation obey locking", async ({
  page,
  browser,
  member,
}, info) => {
  const scheduling: Array<{ at: number; kind: string; detail: string }> = [];
  page.on("console", (message) =>
    scheduling.push({
      at: Date.now(),
      kind: "console",
      detail: message.text(),
    }),
  );
  page.on("pageerror", (error) =>
    scheduling.push({
      at: Date.now(),
      kind: "pageerror",
      detail: error.message,
    }),
  );
  page.on("worker", (worker) => {
    scheduling.push({
      at: Date.now(),
      kind: "worker-created",
      detail: worker.url(),
    });
    worker.on("close", () =>
      scheduling.push({
        at: Date.now(),
        kind: "worker-closed",
        detail: worker.url(),
      }),
    );
  });
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith("/api/v1/vault"))
      scheduling.push({
        at: Date.now(),
        kind: "response",
        detail: `${response.request().method()} ${path} ${response.status()}`,
      });
  });
  await setup(page, member);
  await createRecord(page, { name: "锁定规则账号", password: secret });
  await selectRecord(page, "锁定规则账号");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("导航草稿");
  await page.getByRole("button", { name: "取消编辑", exact: true }).click();
  await page
    .getByRole("dialog", { name: "放弃未保存的修改？" })
    .getByRole("button", { name: "放弃修改", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "账户安全", exact: true }).click();
  await expect(page).toHaveURL(/\/account\/security$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "密码库", exact: true }).click();
  await expect(page.getByLabel("名称", { exact: true })).toHaveCount(0);
  await page.reload();
  await unlock(page);
  const tab = await page.context().newPage();
  await tab.goto("/vault");
  await unlock(tab);
  await tab.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await unlock(page);
  const idleSetting = page.getByLabel("闲置锁定时间", { exact: true });
  await idleSetting.selectOption({ label: "不自动锁定" });
  await tab.bringToFront();
  const previousTime = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(previousTime + 16 * 60_000);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("button", { name: "锁定", exact: true }),
  ).toBeVisible();
  await page.clock.setSystemTime(Date.now());
  await tab.close();
  await page.reload();
  await expect(idleSetting).toHaveValue("0");
  await unlock(page);
  await idleSetting.selectOption("1");
  try {
    scheduling.push({
      at: Date.now(),
      kind: "before-idle",
      detail: `workers=${page.workers().length}`,
    });
    const idleWall = await page.evaluate(() => Date.now());
    await page.clock.setFixedTime(idleWall + 61_000);
    await expect(
      page.getByRole("heading", { name: "密码库已锁定" }),
    ).toBeVisible();
    await expect.poll(() => page.workers().length).toBe(0);
    scheduling.push({
      at: Date.now(),
      kind: "idle-locked",
      detail: `workers=${page.workers().length}`,
    });
    await page.clock.setSystemTime(Date.now());
    await unlock(page);
    expect(page.workers()).toHaveLength(1);
    scheduling.push({
      at: Date.now(),
      kind: "post-idle-unlocked",
      detail: `workers=${page.workers().length}`,
    });
  } finally {
    await info.attach("idle-worker-scheduling", {
      body: JSON.stringify(scheduling, null, 2),
      contentType: "application/json",
    });
  }
  const device = await otherDevice(browser, page, member);
  try {
    await page.getByRole("link", { name: "账户安全", exact: true }).click();
    await page
      .getByRole("button", { name: "退出所有设备", exact: true })
      .click();
    await device.page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      device.page.getByRole("heading", { name: "登录 Keyora", exact: true }),
    ).toBeVisible();
    await expect(
      device.page.getByText("锁定规则账号", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await device.context.close();
  }
});

test("another authenticated account cannot read, write, delete or query this vault", async ({
  page,
  browser,
  member,
  playwright,
}) => {
  await setup(page, member);
  await createRecord(page, { name: "账户隔离账号", password: secret });
  const owner = await snapshot(page);
  if (!owner?.objects[0]) throw new Error("Expected the real saved object.");
  const admin = await playwright.request.newContext({
    baseURL: p05Origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: p05Origin },
  });
  try {
    expect(
      (
        await admin.post("/api/v1/auth/sign-in/email", { data: p05Admin })
      ).status(),
    ).toBe(200);
    const invited = await admin.post("/api/v1/auth/admin/invite", {
      data: { email: `other-${member.email}` },
    });
    expect(invited.status()).toBe(201);
    // 邀请响应只包含邮件发送状态，不再包含任何初始密码。
    const other = invitationResultSchema.parse(await invited.json());
    expect(other.emailSent).toBe(false);
    expect(other.emailError).toBe("邮件服务暂未配置");
    // 为隔离验证给该受邀账户设置已知虚构密码（与邀请邮件无关）。
    const strangerPassword = "fictional-stranger-password-123";
    await withDatabase(async (db) => {
      const updated = await db
        .prepare(
          "UPDATE auth_account SET password=? WHERE userId=(SELECT id FROM auth_user WHERE email=?)",
        )
        .bind(await hashPassword(strangerPassword), other.email)
        .run();
      expect(updated.success).toBe(true);
    });
    const context = await browser.newContext({
      baseURL: p05Origin,
      ignoreHTTPSErrors: true,
    });
    try {
      const stranger = await context.newPage();
      await login(stranger, { email: other.email, password: strangerPassword });
      expect(await snapshot(stranger)).toBeNull();
      const target = owner.objects[0];
      const command = objectBatchSchema.parse({
        requestId: crypto.randomUUID(),
        vaultId: owner.vaultId,
        generationId: owner.generationId,
        expectedVaultRevision: owner.vaultRevision,
        expectedKeyRevision: owner.keyRevision,
        changes: [
          {
            kind: "delete",
            objectId: objectIdSchema.parse(target.objectId),
            objectKind: target.kind,
            expectedObjectRevision: target.revision,
          },
        ],
      });
      expect(
        (
          await stranger.request.post("/api/v1/vault/batches", {
            headers: { Origin: p05Origin },
            data: command,
          })
        ).status(),
      ).toBe(409);
      const receipt = await withDatabase(async (db) =>
        db
          .prepare(
            "SELECT r.request_id FROM mutation_receipts r JOIN auth_user u ON u.id=r.account_id WHERE u.email=? ORDER BY r.created_at DESC LIMIT 1",
          )
          .bind(member.email)
          .first<{ request_id: string }>(),
      );
      if (!receipt) throw new Error("Expected an owner receipt.");
      expect(
        (
          await stranger.request.get(
            `/api/v1/vault/requests/${receipt.request_id}`,
          )
        ).status(),
      ).toBe(404);
      expect((await admin.get("/api/v1/vault")).status()).toBe(200);
      expect(await (await admin.get("/api/v1/vault")).json()).toBeNull();
      expect((await snapshot(page))?.objects).toHaveLength(1);
    } finally {
      await context.close();
    }
  } finally {
    await admin.dispose();
  }
});

test("an admitted save blocks category changes until acknowledgement without stale editor resurrection", async ({
  page,
  member,
}) => {
  await setup(page, member);
  await createRecord(page, { name: "保存中切换分类", password: secret });
  await selectRecord(page, "保存中切换分类");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("已经提交但迟到的内容");
  let writes = 0;
  let release = () => {};
  let admitted = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const committed = new Promise<void>((resolve) => {
    admitted = resolve;
  });
  await page.context().route("**/api/v1/vault/batches", async (route) => {
    writes++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    admitted();
    await held;
    await route.fulfill({ response });
  });
  try {
    await page.getByRole("button", { name: "保存账号", exact: true }).click();
    await committed;
    const mobileCategory = page.getByLabel("手机分类", { exact: true });
    if (await mobileCategory.isVisible())
      await expect(mobileCategory).toBeDisabled();
    // Drawer 打开时侧边栏被 aria-hidden，改用 CSS 定位读取禁用状态
    else
      await expect(
        page
          .locator(".vault-scopes button")
          .filter({ hasText: "回收站" })
          .first(),
      ).toBeDisabled();
    await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
      "已经提交但迟到的内容",
    );
    await expect(
      page.getByRole("heading", { name: "编辑账号", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    release();
    await expect(
      page.getByRole("button", { name: "刷新密码库", exact: true }),
    ).toBeEnabled();
    await expect(
      page.getByRole("heading", { name: "编辑账号", exact: true }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("region", { name: "账号详情", exact: true })
        .getByText("已经提交但迟到的内容", { exact: true }),
    ).toBeVisible();
    await category(page, "trash");
    await expect(
      page.getByRole("heading", { name: "回收站", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "编辑账号", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "账号详情", exact: true }),
    ).toHaveCount(0);
    const saved = await snapshot(page);
    expect(saved?.vaultRevision).toBe(2);
    expect(saved?.objects).toHaveLength(1);
    expect(saved?.objects[0]?.revision).toBe(2);
    expect(writes).toBe(1);
  } finally {
    release();
    await page.context().unroute("**/api/v1/vault/batches");
  }
});

test("a typed folder draft survives background sync before creation", async ({
  page,
  member,
}) => {
  await setup(page, member);
  const addFolder = page.getByRole("button", {
    name: "新增文件夹",
    exact: true,
  });
  if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) {
    await addFolder.tap();
    await expect(
      page.getByLabel("文件夹名称", { exact: true }),
    ).not.toBeFocused();
  } else {
    await addFolder.click();
  }
  const creation = page.getByRole("dialog", { name: "新建文件夹" });
  const desktop = await page.evaluate(
    () => matchMedia("(min-width: 768px)").matches,
  );
  const direction = desktop ? "right" : "down";
  await expect(creation).toHaveAttribute("data-swipe-direction", direction);

  await expect(creation.getByRole("radio", { name: "默认" })).toBeChecked();
  await creation.getByRole("radio", { name: "蓝色" }).check();
  const name = page.getByLabel("文件夹名称", { exact: true });
  await name.fill("虚构未保存的文件夹");
  const response = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === "/api/v1/vault" &&
      item.request().method() === "GET",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  expect((await response).status()).toBe(200);
  await expect(page.getByLabel("文件夹名称", { exact: true })).toHaveValue(
    "虚构未保存的文件夹",
  );
  await expect(creation.getByRole("radio", { name: "蓝色" })).toBeChecked();
  await page.getByRole("button", { name: "创建文件夹", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "虚构未保存的文件夹", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("button", { name: "虚构未保存的文件夹", exact: true })
      .locator("svg"),
  ).toHaveAttribute("stroke", "#3182E6");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page
    .getByRole("button", { name: "虚构未保存的文件夹 的文件夹操作" })
    .click();
  await page.getByRole("menuitem", { name: "编辑文件夹" }).click();
  const editor = page.getByRole("dialog", { name: "编辑文件夹" });
  await expect(editor).toHaveAttribute("data-swipe-direction", direction);
  await expect(editor.getByLabel("文件夹名称")).toHaveValue(
    "虚构未保存的文件夹",
  );
  await expect(editor.getByRole("radio", { name: "蓝色" })).toBeChecked();
  await expect(editor.getByRole("button", { name: "保存修改" })).toBeDisabled();
  await editor.getByRole("radio", { name: "绿色" }).check();
  await editor.getByRole("button", { name: "保存修改" }).click();
  await expect(editor).toBeHidden();
  await refresh(page);
  await page
    .getByRole("button", { name: "虚构未保存的文件夹 的文件夹操作" })
    .click();
  await page.getByRole("menuitem", { name: "编辑文件夹" }).click();
  await expect(editor.getByRole("radio", { name: "绿色" })).toBeChecked();
  await editor.getByRole("radio", { name: "默认" }).check();
  await editor.getByLabel("文件夹名称").fill("已更名的虚构文件夹");
  await editor.getByRole("button", { name: "保存修改" }).click();
  await expect(editor).toBeHidden();
  await refresh(page);
  await expect(
    page.getByRole("button", { name: "已更名的虚构文件夹", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "虚构未保存的文件夹", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "已更名的虚构文件夹 的文件夹操作" })
    .click();
  await page.getByRole("menuitem", { name: "编辑文件夹" }).click();
  await expect(editor.getByRole("radio", { name: "默认" })).toBeChecked();
});
