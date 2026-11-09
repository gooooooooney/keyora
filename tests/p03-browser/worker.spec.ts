import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

async function token() {
  const vars = await readFile(".dev.vars", "utf8");
  const match = vars.match(/^P03_ACCESS_TOKEN=["']?([^\s"']+)/m);
  if (!match?.[1]) throw new Error("Local P03 test credentials are missing.");
  return match[1];
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByText("测试访问码", { exact: true }).click();
  await page.getByLabel("仅填写专用测试访问码").fill(await token());
});

test("runs crypto and D1 checks in a real Worker and downloads the report", async ({
  page,
  browserName,
}) => {
  const workerEvent = page.waitForEvent("worker");
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  const worker = await workerEvent;
  expect(await worker.evaluate(() => typeof document)).toBe("undefined");
  await expect(
    page.getByRole("heading", { name: "这台设备的全部测试通过" }),
  ).toBeVisible();
  await expect(page.locator('li[data-status="passed"]')).toHaveCount(8);
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载设备测试报告" }).click();
  const download = await downloadEvent;
  const path = await download.path();
  if (!path) throw new Error("Report download missing.");
  const report = JSON.parse(await readFile(path, "utf8"));
  expect(report.execution).toBe("dedicated-worker");
  expect(
    report.checks.every(
      (check: { status: string }) => check.status === "passed",
    ),
  ).toBe(true);
  expect(JSON.stringify(report)).not.toContain(await token());
  if (process.env.KEYORA_P03_BASE_URL) {
    await writeFile(
      `docs/evidence/p03-worker/remote-${browserName}.json`,
      `${JSON.stringify(report, null, 2)}\n`,
    );
    await page.getByText("测试访问码", { exact: true }).click();
    await page.screenshot({
      path: `docs/evidence/p03-worker/remote-${browserName}.png`,
      fullPage: true,
    });
  }
});

test("cancels an active Worker and can start a fresh run", async ({ page }) => {
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  await page.getByRole("button", { name: "取消测试" }).click();
  await expect(page.getByRole("alert")).toContainText("测试已取消");
  await expect(
    page.getByRole("button", { name: "开始真实环境测试" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  await expect(
    page.getByRole("heading", { name: "这台设备的全部测试通过" }),
  ).toBeVisible();
});

test("reports a Worker startup failure and allows retry", async ({
  page,
  context,
}) => {
  await context.route("**/p03.worker-*.js", (route) => route.abort());
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  await expect(page.getByRole("alert")).toContainText("后台计算启动或运行失败");
  await context.unroute("**/p03.worker-*.js");
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  await expect(
    page.getByRole("heading", { name: "这台设备的全部测试通过" }),
  ).toBeVisible();
});

test("times out an unresponsive Worker and restores the controls", async ({
  page,
  context,
}) => {
  await context.route("**/p03.worker-*.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "self.onmessage = () => {};",
    }),
  );
  await page.clock.install();
  const workerEvent = page.waitForEvent("worker");
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  await workerEvent;
  await expect(page.getByRole("button", { name: "取消测试" })).toBeVisible();
  await page.clock.fastForward(180_001);
  await expect(page.getByRole("alert")).toContainText("后台测试超时");
  await expect(
    page.getByRole("button", { name: "开始真实环境测试" }),
  ).toBeEnabled();
});

test("rejects a malformed Worker report without offering a download", async ({
  page,
  context,
}) => {
  await context.route("**/p03.worker-*.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'self.onmessage = () => self.postMessage({ kind: "complete", report: {} });',
    }),
  );
  await page.getByRole("button", { name: "开始真实环境测试" }).click();
  await expect(page.getByRole("alert")).toContainText("后台测试结果格式无效");
  await expect(
    page.getByRole("button", { name: "下载设备测试报告" }),
  ).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "开始真实环境测试" }),
  ).toBeEnabled();
});
