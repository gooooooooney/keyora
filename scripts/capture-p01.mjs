import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { chromium, expect } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";
const directory = "artifacts/P01";
await mkdir(`${directory}/review`, { recursive: true });
const browser = await chromium.launch();
try {
  const samples = [];
  for (let sample = 0; sample < 5; sample++) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const start = performance.now();
    const response = await page.goto(`${baseURL}/vault`);
    const button = page.getByRole("button", { name: "进入演示密码库" });
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.getByRole("link", { name: /个人邮箱/ })).toBeVisible();
    const elapsed = performance.now() - start;
    assert.equal(response?.status(), 200);
    assert.deepEqual(errors, []);
    samples.push(Math.round(elapsed));
    await context.close();
  }
  const sorted = samples.toSorted((left, right) => left - right);
  const report = {
    claim:
      "Local production-optimized demo navigation through successful unlock is within the proposed 2000ms median budget.",
    baseline:
      "ccb3f7c has no application or health endpoint. No speedup comparison is possible.",
    browser: browser.version(),
    viewport: "1440x1000",
    network: "loopback, no throttling",
    cache: "fresh browser context per sample; running preview server",
    timedWork:
      "navigation, bundle loading, render, automation wait, unlock click, visible example record",
    excludes:
      "browser launch, server startup, Cloudflare network, mobile devices, real cryptography",
    samplesMs: samples,
    medianMs: sorted[2],
    rangeMs: [sorted[0], sorted[4]],
    failures: 0,
  };
  await writeFile(
    `${directory}/performance.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  );
  assert.ok(
    sorted[2] <= 2000,
    "Local demo readiness exceeds the proposed median budget.",
  );
  console.log(JSON.stringify(report));

  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    recordVideo: {
      dir: `${directory}/review`,
      size: { width: 1440, height: 1000 },
    },
  });
  const page = await context.newPage();
  await page.goto(`${baseURL}/vault`);
  await expect(
    page.getByRole("button", { name: "进入演示密码库" }),
  ).toBeVisible();
  await page.screenshot({
    path: `${directory}/review/desktop-locked.png`,
    fullPage: true,
  });
  await page.waitForTimeout(4500);
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await page.waitForTimeout(3500);
  await page.getByRole("link", { name: /个人邮箱/ }).click();
  await page.screenshot({
    path: `${directory}/review/desktop-vault.png`,
    fullPage: true,
  });
  await page.waitForTimeout(4000);
  await page.getByRole("button", { name: "显示密码" }).click();
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "进入演示密码库" }),
  ).toBeVisible();
  await page.waitForTimeout(3500);
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await page.getByRole("button", { name: "移除此示例" }).click();
  await expect(page.getByRole("link", { name: /个人邮箱/ })).toHaveCount(0);
  await page.waitForTimeout(3500);
  await page.getByRole("button", { name: "重置演示" }).click();
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "进入演示密码库" }).click();
  await page.getByRole("link", { name: /个人邮箱/ }).click();
  await page.waitForTimeout(3500);
  await page.goto(`${baseURL}/api/missing`);
  await expect(page.locator("body")).toContainText("NOT_FOUND");
  await page.screenshot({
    path: `${directory}/review/api-404.png`,
    fullPage: true,
  });
  await page.waitForTimeout(3500);
  const video = page.video();
  await context.close();
  if (!video) throw new Error("Video was not recorded.");
  await video.saveAs(`${directory}/review/flow.webm`);

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(`${baseURL}/vault`);
  await mobilePage.screenshot({
    path: `${directory}/review/mobile-locked.png`,
    fullPage: true,
  });
  await mobilePage.getByRole("button", { name: "进入演示密码库" }).click();
  await mobilePage.screenshot({
    path: `${directory}/review/mobile-list.png`,
    fullPage: true,
  });
  await mobilePage.getByRole("link", { name: /个人邮箱/ }).click();
  await mobilePage.screenshot({
    path: `${directory}/review/mobile-detail.png`,
    fullPage: true,
  });
  await mobile.close();
} finally {
  await browser.close();
}
