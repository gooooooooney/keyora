import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const base = "http://127.0.0.1:4173";
await mkdir("artifacts/P02", { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/vault`);
  await page.getByRole("button", { name: "解锁密码库", exact: true }).click();
  await page.getByRole("link", { name: "备份与恢复", exact: true }).click();
  await page.getByLabel("验证主密码", { exact: true }).fill("demo-master-2026");
  await page.getByLabel("独立备份口令").fill("benchmark-demo-pass");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载当前演示备份" }).click();
  const download = await pending;
  const path = await download.path();
  assert.ok(path);
  const backup = JSON.parse(await readFile(path, "utf8"));
  const template = backup.data.records[0];
  backup.data.records = Array.from({ length: 1000 }, (_, index) => ({
    ...template,
    id: `bulk-${index}`,
    name: `示例账号 ${index}`,
    username: `bulk-user-${index}@example.com`,
  }));
  backup.checksum = createHash("sha256")
    .update(JSON.stringify(backup.data))
    .digest("hex");
  await page.getByLabel("演示备份文件").setInputFiles({
    name: "bulk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page
    .getByLabel("备份口令", { exact: true })
    .fill("benchmark-demo-pass");
  await page.getByRole("button", { name: "校验备份" }).click();
  await page.getByLabel("我已下载并保存当前数据的备份").check();
  await page.getByRole("button", { name: "整体替换密码库" }).click();
  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("备份恢复完成");
  await page.getByRole("button", { name: /^全部账号/ }).click();
  const list = page.getByRole("region", { name: "账号列表" });
  await expect(list.getByText("1000 条记录", { exact: true })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "搜索账号" });
  const samples = [];
  for (const index of [111, 222, 333, 444, 555]) {
    await search.fill("");
    await expect(list.getByText("1000 条记录", { exact: true })).toBeVisible();
    await page.evaluate(() => {
      const input = document.querySelector('input[aria-label="搜索账号"]');
      if (!input) throw new Error("Search input missing.");
      window.__keyoraSearchProbe = null;
      input.addEventListener(
        "input",
        () => {
          const start = performance.now();
          const list = document.querySelector('[aria-label="账号列表"]');
          if (!list) throw new Error("Record list missing.");
          const observer = new MutationObserver(() => {
            if (list.querySelectorAll("tbody tr").length === 1) {
              observer.disconnect();
              requestAnimationFrame(() => {
                window.__keyoraSearchProbe = performance.now() - start;
              });
            }
          });
          observer.observe(list, { childList: true, subtree: true });
        },
        { once: true },
      );
    });
    await search.fill(`bulk-user-${index}@example.com`);
    await expect(list.getByRole("table").locator("tbody tr")).toHaveCount(1);
    await expect(
      list.getByRole("link", { name: new RegExp(`示例账号 ${index}`) }),
    ).toBeVisible();
    await page.waitForFunction(() => window.__keyoraSearchProbe !== null);
    const result = await page.evaluate(() => window.__keyoraSearchProbe);
    assert.equal(
      typeof result,
      "number",
      "Search timing must be numeric, not a readiness flag.",
    );
    assert.ok(Number.isFinite(result) && result >= 0);
    samples.push(result);
  }
  assert.deepEqual(errors, []);
  const sorted = samples.toSorted((left, right) => left - right);
  const result = {
    browser: browser.version(),
    records: 1000,
    viewport: "1440x1000",
    network: "loopback",
    metric:
      "input event to next frame after the verified one-result list is committed",
    samplesMs: samples,
    medianMs: sorted[2],
    rangeMs: [sorted[0], sorted[4]],
    failures: 0,
    budgetMs: 150,
    baseline: "P01 has no search; no speedup comparison.",
    limitation:
      "Local UI budget probe, not a production benchmark or CPU attribution.",
  };
  await writeFile(
    "artifacts/P02/search-performance.json",
    `${JSON.stringify(result, null, 2)}\n`,
  );
  assert.ok(
    result.medianMs <= result.budgetMs,
    "Search exceeds the proposed median UI budget.",
  );
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
