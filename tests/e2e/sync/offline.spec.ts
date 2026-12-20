import type { Page } from "@playwright/test";
import { p05Master } from "./environment";
import {
  createRecord,
  evidence,
  expect,
  selectRecord,
  setup,
  test,
  unlock,
} from "./helpers";

const secret = "fictional-offline-record-secret-marker";

/**
 * 离线路径依赖 Service Worker 缓存应用外壳与密码库 Worker 脚本。当前
 * Playwright 的 WebKit 内核虽能注册 SW，但离线时不会经 SW 加载 Worker
 * 脚本，离线解锁无法完成；真实 Safari 行为在 P07 设备验证中确认。
 */
function requireChromiumWithServiceWorker(
  page: Page,
  info: { project: { name: string } },
) {
  test.skip(
    info.project.name !== "chromium",
    "离线用例当前仅在 Chromium 内核验证。",
  );
  return page
    .waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, {
      timeout: 8000,
    })
    .then(() => true)
    .catch(() => {
      test.skip(true, "当前浏览器内核未启用 Service Worker 外壳缓存。");
      return false;
    });
}

test("offline unlock uses the local ciphertext cache and blocks edits until reconnect", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  await createRecord(page, { name: "离线查看账号", password: secret });
  await requireChromiumWithServiceWorker(page, info);
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();

  await page.context().setOffline(true);
  await unlock(page);
  await selectRecord(page, "离线查看账号");
  await expect(page.getByText(/离线模式：当前显示的是/)).toBeVisible();
  await evidence(page, info.project.name, "offline-unlock");

  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("离线修改尝试");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText(
    "当前显示的是离线快照，联网刷新后才能保存修改。",
  );
  await expect(page.getByLabel("名称", { exact: true })).toHaveValue(
    "离线修改尝试",
  );
  await evidence(page, info.project.name, "offline-edit-blocked");

  await page.getByRole("button", { name: "取消编辑", exact: true }).click();
  await page
    .getByRole("dialog", { name: "放弃未保存的修改？" })
    .getByRole("button", { name: "放弃修改", exact: true })
    .click();
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText(/离线模式：当前显示的是/)).toHaveCount(0);

  await selectRecord(page, "离线查看账号");
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await page.getByLabel("名称", { exact: true }).fill("离线查看账号二");
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "编辑账号", exact: true }),
  ).toHaveCount(0);
  await selectRecord(page, "离线查看账号二");
  await expect(page.getByText(/离线模式：当前显示的是/)).toHaveCount(0);
});

test("cold offline start reopens the app shell and vault from local caches", async ({
  page,
  member,
}, info) => {
  await setup(page, member);
  await createRecord(page, { name: "冷启动账号", password: secret });
  await requireChromiumWithServiceWorker(page, info);

  await page.context().setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: /离线解锁密码库/ }),
  ).toBeVisible();
  await evidence(page, info.project.name, "offline-entry");
  await page.getByRole("button", { name: /离线解锁密码库/ }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定" }),
  ).toBeVisible();
  await page.getByLabel("主密码", { exact: true }).fill(p05Master);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "新增账号", exact: true }).first(),
  ).toBeVisible();
  await selectRecord(page, "冷启动账号");
  await expect(page.getByText(/离线模式：当前显示的是/)).toBeVisible();
  await evidence(page, info.project.name, "cold-offline-open");

  await page.context().setOffline(false);
  await page.reload();
  await unlock(page);
  await selectRecord(page, "冷启动账号");
  await expect(page.getByText(/离线模式：当前显示的是/)).toHaveCount(0);
});
