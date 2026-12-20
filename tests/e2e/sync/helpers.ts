import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  test as base,
  expect,
  type Page,
} from "@playwright/test";
import { getPlatformProxy } from "wrangler";
import {
  accountVaultSchema,
  batchResultSchema,
  type ObjectBatchChange,
  objectBatchSchema,
} from "../../../src/contracts/vault";
import { encodeUtf8 } from "../../../src/core/crypto/encoding";
import { objectIdSchema } from "../../../src/core/crypto/protocol";
import { encryptObject, unwrapVaultKey } from "../../../src/core/crypto/vault";
import {
  folderSchema,
  RETENTION_MS,
  type RecordDraft,
  recordSchema,
} from "../../../src/core/domain/vault";
import { provisionAccount } from "../../../src/worker/auth/provision";
import { p05Admin, p05Master, p05Origin } from "./environment";

export type Member = { email: string; password: string };
let administration: APIRequestContext | undefined;

export const test = base.extend<{ member: Member }>({
  member: async ({ playwright }, use, info) => {
    if (!administration) {
      administration = await playwright.request.newContext({
        baseURL: p05Origin,
        ignoreHTTPSErrors: true,
        extraHTTPHeaders: {
          Origin: p05Origin,
          "CF-Connecting-IP": `p05-admin-${info.project.name}`,
          Connection: "close",
        },
      });
      const login = await administration.post("/api/v1/auth/sign-in/email", {
        data: p05Admin,
      });
      expect(login.status(), await login.text()).toBe(200);
    }
    const id = createHash("sha256")
      .update(`${info.project.name}:${info.titlePath.join("/")}`)
      .digest("hex")
      .slice(0, 16);
    const email = `p05-${id}@example.com`;
    const password = `fictional-p05-member-${id}`;
    // 邀请接口不再返回初始密码：直接在隔离数据库中以已知虚构密码创建受邀成员。
    await withDatabase(async (db) => {
      const authority = await db
        .prepare(
          "SELECT a.userId AS userId, s.id AS sessionId FROM auth_access a JOIN auth_session s ON s.userId=a.userId JOIN auth_user u ON u.id=a.userId JOIN invites i ON i.email=u.email WHERE a.role='superadmin' AND s.expiresAt > ? LIMIT 1",
        )
        .bind(String(Date.now()))
        .first<{ userId: string; sessionId: string }>();
      if (!authority)
        throw new Error("隔离数据库中必须存在有效的超级管理员会话。");
      await provisionAccount(db, {
        email,
        password,
        authority: {
          kind: "session",
          userId: authority.userId,
          sessionId: authority.sessionId,
        },
      });
    });
    await use({ email, password });
  },
});

test.afterAll(async () => {
  await administration?.dispose();
  administration = undefined;
});

export async function login(page: Page, member: Member) {
  await page.context().setExtraHTTPHeaders({
    "CF-Connecting-IP": createHash("sha256")
      .update(member.email)
      .digest("hex")
      .slice(0, 24),
  });
  await page.goto("/vault");
  await page.getByLabel("邮箱", { exact: true }).fill(member.email);
  await page.getByLabel("登录密码", { exact: true }).fill(member.password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible();
}

export async function setup(page: Page, member: Member) {
  await login(page, member);
  await expect(page.getByRole("heading", { name: "创建密码库" })).toBeVisible();
  await page.getByLabel("主密码", { exact: true }).fill(p05Master);
  await page.getByLabel("确认主密码", { exact: true }).fill(p05Master);
  await page.getByRole("button", { name: "生成恢复密钥", exact: true }).click();
  const recovery = page.getByLabel("恢复密钥", { exact: true });
  await expect(recovery).toBeVisible();
  const phrase = await recovery.inputValue();
  expect(phrase.length).toBeGreaterThanOrEqual(40);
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
  await expect(recovery).toHaveCount(0);
  return phrase;
}

export async function unlock(page: Page) {
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.getByLabel("主密码", { exact: true }).fill(p05Master);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();
}

export async function otherDevice(
  browser: Browser,
  page: Page,
  member: Member,
) {
  const context = await browser.newContext({
    baseURL: p05Origin,
    ignoreHTTPSErrors: true,
    viewport: page.viewportSize() ?? { width: 1280, height: 800 },
  });
  try {
    const device = await context.newPage();
    await login(device, member);
    await unlock(device);
    return { context, page: device };
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function refresh(page: Page) {
  const response = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === "/api/v1/vault" &&
      item.request().method() === "GET",
  );
  await page.getByRole("button", { name: "刷新密码库", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(
    page.getByRole("button", { name: "刷新密码库", exact: true }),
  ).toBeEnabled();
}

export async function createRecord(
  page: Page,
  draft: Partial<RecordDraft> & { name: string },
) {
  await page
    .getByRole("button", { name: "新增账号", exact: true })
    .first()
    .click();
  await fillRecord(page, draft);
  await saveRecord(page);
}

export async function fillRecord(
  page: Page,
  draft: Partial<RecordDraft> & { name: string },
) {
  await page.getByLabel("名称", { exact: true }).fill(draft.name);
  await page
    .getByLabel("用户名或邮箱", { exact: true })
    .fill(draft.username ?? "fictional-p05-user@example.com");
  await page
    .getByLabel("账号密码", { exact: true })
    .fill(draft.password ?? "fictional-p05-record-password");
  await page
    .getByLabel("网址", { exact: true })
    .fill(draft.website ?? "https://example.com");
  await page
    .getByLabel("备注", { exact: true })
    .fill(draft.notes ?? "仅用于虚构数据验证。");
  if (draft.folderId !== undefined)
    await page
      .getByLabel("文件夹", { exact: true })
      .selectOption(draft.folderId ?? "");
  if (draft.favorite)
    await page.getByLabel("收藏账号", { exact: true }).check();
}

export async function saveRecord(page: Page) {
  const response = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === "/api/v1/vault/batches" &&
      item.request().method() === "POST",
  );
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "新增账号", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "编辑账号", exact: true }),
  ).toHaveCount(0);
}

export async function selectRecord(page: Page, name: string) {
  const back = page.getByRole("button", { name: "返回账号列表", exact: true });
  if (await back.isVisible()) await back.click();
  await page.getByLabel("搜索账号", { exact: true }).fill(name);
  await page
    .getByRole("button", { name, exact: false })
    .filter({ has: page.locator("strong", { hasText: name }) })
    .first()
    .click();
}

export async function category(
  page: Page,
  scope: "all" | "favorites" | "trash",
) {
  const labels = { all: "全部账号", favorites: "收藏", trash: "回收站" };
  const mobile = page.getByLabel("手机分类", { exact: true });
  if (await mobile.isVisible()) await mobile.selectOption(scope);
  else
    await page
      .getByRole("button", { name: new RegExp(`^${labels[scope]}`) })
      .first()
      .click();
}

export async function snapshot(page: Page) {
  const response = await page.request.get("/api/v1/vault");
  expect(response.status(), await response.text()).toBe(200);
  return accountVaultSchema.nullable().parse(await response.json());
}

export async function seedRecords(
  page: Page,
  count: number,
  options: { expired?: boolean; folder?: boolean } = {},
) {
  const current = await snapshot(page);
  if (!current) throw new Error("Create a fictional vault before seeding.");
  const key = await unwrapVaultKey(p05Master, current.masterEnvelope);
  const folderId = objectIdSchema.parse("p05-seeded-folder");
  const changes: ObjectBatchChange[] = [];
  const deletedAt = options.expired ? Date.now() - RETENTION_MS - 60_000 : null;
  try {
    if (options.folder) {
      changes.push({
        kind: "put",
        expectedObjectRevision: null,
        deletedAt: null,
        object: await encryptObject({
          vaultKey: key,
          vaultId: current.vaultId,
          generationId: current.generationId,
          objectId: folderId,
          kind: "folder",
          revision: 1,
          plaintext: encodeUtf8(
            JSON.stringify(
              folderSchema.parse({ id: folderId, name: "虚构批量文件夹" }),
            ),
          ),
        }),
      });
    }
    const records = Array.from({ length: count }, (_, index) =>
      recordSchema.parse({
        id: `p05-seeded-${index.toString().padStart(4, "0")}`,
        name: `虚构性能账号 ${index.toString().padStart(4, "0")}`,
        username: `fictional-${index}@example.com`,
        password: `fictional-record-secret-${index}`,
        website: "https://example.com",
        notes: "fictional-seeded-secret-marker",
        folderId: options.folder ? folderId : null,
        favorite: index % 10 === 0,
        revision: 1,
        deletedAt,
      }),
    );
    for (let start = 0; start < records.length; start += 100) {
      changes.push(
        ...(await Promise.all(
          records.slice(start, start + 100).map(
            async (record): Promise<ObjectBatchChange> => ({
              kind: "put",
              expectedObjectRevision: null,
              deletedAt,
              object: await encryptObject({
                vaultKey: key,
                vaultId: current.vaultId,
                generationId: current.generationId,
                objectId: objectIdSchema.parse(record.id),
                kind: "record",
                revision: 1,
                plaintext: encodeUtf8(JSON.stringify(record)),
              }),
            }),
          ),
        )),
      );
    }
    const command = objectBatchSchema.parse({
      requestId: crypto.randomUUID(),
      vaultId: current.vaultId,
      generationId: current.generationId,
      expectedVaultRevision: current.vaultRevision,
      expectedKeyRevision: current.keyRevision,
      changes,
    });
    const response = await page.request.post("/api/v1/vault/batches", {
      headers: { Origin: p05Origin },
      data: command,
    });
    expect(response.status(), await response.text()).toBe(200);
    const result = batchResultSchema.parse(await response.json());
    expect(result.changedCount).toBe(count + (options.folder ? 1 : 0));
    return { records, folderId, result };
  } finally {
    key.fill(0);
  }
}

export async function withDatabase<T>(
  operation: (db: D1Database) => Promise<T>,
): Promise<T> {
  const configPath = process.env.KEYORA_P05_TEST_CONFIG;
  const root = process.env.KEYORA_P05_STATE;
  if (!configPath || !root)
    throw new Error("P05 isolated environment is required.");
  const proxy = await getPlatformProxy<{ KEYORA_DB: D1Database }>({
    configPath,
    persist: { path: join(root, "v3") },
    remoteBindings: false,
  });
  try {
    return await operation(proxy.env.KEYORA_DB);
  } finally {
    await proxy.dispose();
  }
}

export async function evidence(page: Page, project: string, name: string) {
  const directory = join("docs/evidence/p05-completion/review", project);
  await mkdir(directory, { recursive: true });
  await page.screenshot({
    path: join(directory, `${name}.png`),
    fullPage: true,
  });
}

export async function assertNoPersistentSecrets(
  context: BrowserContext,
  markers: string[],
) {
  for (const page of context.pages()) {
    const values = await page.evaluate(() =>
      JSON.stringify({
        local: { ...localStorage },
        session: { ...sessionStorage },
      }),
    );
    for (const marker of markers) expect(values).not.toContain(marker);
  }
}

export { expect };
