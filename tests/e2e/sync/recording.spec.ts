import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { promisify } from "node:util";
import {
  createRecord,
  expect,
  fillRecord,
  selectRecord,
  setup,
  test,
} from "./helpers";

const execute = promisify(execFile);

test("review recording shows a confirmed save, offline draft and lock cleanup", async ({
  page,
  member,
}) => {
  test.skip(
    process.env.KEYORA_P05_RECORD !== "1",
    "The review recording is generated separately from functional and performance runs.",
  );
  test.setTimeout(120_000);
  const began = Date.now();
  await setup(page, member);
  await page.waitForTimeout(3500);
  await createRecord(page, {
    name: "虚构审阅账号",
    username: "review@example.com",
    password: "fictional-review-password",
  });
  await selectRecord(page, "虚构审阅账号");
  await page.waitForTimeout(6000);
  await page.getByRole("button", { name: "编辑账号", exact: true }).click();
  await fillRecord(page, {
    name: "未保存的断网草稿",
    username: "review@example.com",
    password: "fictional-review-password",
  });
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "保存账号", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重试原请求", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(6500);
  await page.getByRole("button", { name: "取消编辑", exact: true }).click();
  await page
    .getByRole("dialog", { name: "放弃未保存的修改？" })
    .getByRole("button", { name: "放弃修改", exact: true })
    .click();
  await page.getByRole("button", { name: "锁定", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "密码库已锁定", exact: true }),
  ).toBeVisible();
  await page.context().setOffline(false);
  const padding = 36_000 - (Date.now() - began);
  if (padding > 0) await page.waitForTimeout(padding);
  const video = page.video();
  if (!video) throw new Error("Playwright video recording is required.");
  await page.close();
  const path = await video.path();
  const directory = "docs/evidence/p05-completion/review";
  await mkdir(directory, { recursive: true });
  await execute("ffmpeg", [
    "-y",
    "-i",
    path,
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "26",
    "-movflags",
    "+faststart",
    `${directory}/flow.mp4`,
  ]);
  const probe = await execute("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    `${directory}/flow.mp4`,
  ]);
  const duration = Number(probe.stdout.trim());
  expect(duration).toBeGreaterThanOrEqual(30);
  expect(duration).toBeLessThanOrEqual(60);
});
