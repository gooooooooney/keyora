import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import type { Page, Response } from "@playwright/test";
import { z } from "zod";
import {
  accountVaultSchema,
  batchResultSchema,
} from "../../../src/contracts/vault";
import {
  evidence,
  expect,
  otherDevice,
  refresh,
  seedRecords,
  selectRecord,
  setup,
  snapshot,
  test,
} from "./helpers";

const execute = promisify(execFile);
const enabled = process.env.KEYORA_P05_PERF === "1";
const output = "docs/evidence/p05-completion/performance";
const traceSchema = z.object({
  traceEvents: z.array(
    z.object({
      name: z.string(),
      ph: z.string().optional(),
      cat: z.string().optional(),
      ts: z.number().optional(),
      dur: z.number().optional(),
      pid: z.number().optional(),
      tid: z.number().optional(),
      args: z.unknown().optional(),
    }),
  ),
});

async function profileRefresh(page: Page) {
  const session = await page.context().newCDPSession(page);
  try {
    const completed = new Promise<string>((resolve, reject) =>
      session.once("Tracing.tracingComplete", (raw: unknown) => {
        const event = z.object({ stream: z.string() }).safeParse(raw);
        if (event.success) resolve(event.data.stream);
        else reject(event.error);
      }),
    );
    await session.send("Tracing.start", {
      categories:
        "toplevel,devtools.timeline,v8,blink.user_timing,disabled-by-default-v8.cpu_profiler",
      transferMode: "ReturnAsStream",
    });
    await refresh(page);
    await session.send("Tracing.end");
    const stream = await completed;
    let raw = "";
    for (;;) {
      const chunk = z
        .object({
          data: z.string(),
          base64Encoded: z.boolean().optional(),
          eof: z.boolean().optional(),
        })
        .parse(await session.send("IO.read", { handle: stream }));
      raw += chunk.base64Encoded
        ? Buffer.from(chunk.data, "base64").toString("utf8")
        : chunk.data;
      if (chunk.eof) break;
    }
    await session.send("IO.close", { handle: stream });
    await writeFile(`${output}/refresh-profile.json`, raw);
    const trace = traceSchema.parse(JSON.parse(raw));
    const names = new Map<string, string>();
    for (const event of trace.traceEvents) {
      if (event.name !== "thread_name") continue;
      const args = z.object({ name: z.string() }).safeParse(event.args);
      if (args.success) names.set(`${event.pid}:${event.tid}`, args.data.name);
    }
    const tasks = new Map<
      string,
      { name: string; durationMs: number; tasks: number }
    >();
    for (const event of trace.traceEvents) {
      if (event.ph !== "X" || !event.dur || !event.name.endsWith("RunTask"))
        continue;
      const id = `${event.pid}:${event.tid}`;
      const thread = tasks.get(id) ?? {
        name: names.get(id) ?? id,
        durationMs: 0,
        tasks: 0,
      };
      thread.durationMs += event.dur / 1000;
      thread.tasks++;
      tasks.set(id, thread);
    }
    return {
      method:
        "Separate Chromium trace of one actual 1000-record explicit refresh, excluded from latency samples.",
      threads: [...tasks.values()]
        .sort((a, b) => b.durationMs - a.durationMs)
        .slice(0, 12),
      trace: `${output}/refresh-profile.json`,
    };
  } finally {
    await session.detach();
  }
}

function summary(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (median === undefined)
    throw new Error("A completed benchmark requires samples.");
  return {
    medianMs: median,
    minMs: sorted[0],
    maxMs: sorted.at(-1),
    count: sorted.length,
  };
}

function wire(responses: Response[], started: number, ended: number) {
  return responses.flatMap((response) => {
    const timing = response.request().timing();
    if (
      timing.startTime < started ||
      timing.startTime > ended ||
      timing.responseEnd < 0
    )
      return [];
    return [
      {
        path: new URL(response.url()).pathname,
        method: response.request().method(),
        status: response.status(),
        durationMs: timing.responseEnd,
        responseStartMs: timing.responseStart,
      },
    ];
  });
}

test("performance of actual save acknowledgement and second-device explicit refresh with 1000 encrypted records", async ({
  page,
  browser,
  member,
}) => {
  test.skip(
    !enabled,
    "Run the dedicated performance command after functional checks and when the machine is otherwise idle.",
  );
  test.setTimeout(180_000);
  await mkdir(output, { recursive: true });
  const system = {
    uptime: (await execute("uptime")).stdout.trim(),
    cores: Number((await execute("nproc")).stdout.trim()),
    node: process.version,
    network:
      "One isolated localhost HTTPS Worker/D1 runtime, two Chromium contexts.",
    claim:
      "Five real UI save acknowledgements and five alternating second-device explicit refreshes on a verified 1000-record library each have median latency at most 2000ms. This is a local budget check, not a remote or KDF speedup claim.",
  };
  await setup(page, member);
  const fixture = await seedRecords(page, 1000);
  await refresh(page);
  const before = await snapshot(page);
  expect(
    before?.objects.filter((object) => object.kind === "record"),
  ).toHaveLength(1000);
  const records = page.getByRole("region", { name: "账号列表", exact: true });
  await expect(records.getByText("1000 条记录", { exact: true })).toBeVisible();
  await expect(records.getByRole("table").locator("tbody tr")).toHaveCount(20);
  await page
    .getByRole("searchbox", { name: "搜索账号" })
    .fill(fixture.records[999].name);
  await expect(
    records.getByText(fixture.records[999].name, { exact: true }),
  ).toBeVisible();
  await selectRecord(page, fixture.records[0].name);
  const device = await otherDevice(browser, page, member);
  const samples: Array<{
    iteration: number;
    saveMs: number;
    refreshMs: number;
    vaultRevision: number;
    objectCount: number;
    saveWire: ReturnType<typeof wire>;
    refreshWire: ReturnType<typeof wire>;
  }> = [];
  const failures: string[] = [];
  const primaryResponses: Response[] = [];
  const secondaryResponses: Response[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/api/v1/vault"))
      primaryResponses.push(response);
  });
  device.page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/api/v1/vault"))
      secondaryResponses.push(response);
  });
  try {
    await selectRecord(device.page, fixture.records[0].name);
    for (let iteration = 0; iteration < 5; iteration++) {
      await page.getByRole("button", { name: "编辑账号", exact: true }).click();
      const note = `fictional-performance-confirmed-${iteration}`;
      await page.getByLabel("备注", { exact: true }).fill(note);
      const saveWall = Date.now();
      const acknowledge = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/vault/batches" &&
          response.request().method() === "POST" &&
          response.request().timing().startTime >= saveWall,
      );
      const saveStart = performance.now();
      await page
        .getByRole("button", { name: "保存账号", exact: true })
        .evaluate((button) => {
          if (!(button instanceof HTMLButtonElement))
            throw new Error("Expected a real button.");
          if (button.disabled)
            throw new Error("Cannot benchmark a disabled button.");
          button.click();
        });
      const saved = await acknowledge;
      expect(saved.request().timing().startTime).toBeGreaterThanOrEqual(
        saveWall,
      );
      expect(saved.status()).toBe(200);
      const result = batchResultSchema.parse(await saved.json());
      expect(result.changedCount).toBe(1);
      await expect(
        page.getByRole("heading", { name: "编辑账号", exact: true }),
      ).toHaveCount(0);
      await expect(
        page
          .getByRole("region", { name: "账号详情", exact: true })
          .getByText(note, { exact: true }),
      ).toBeVisible();
      const saveMs = performance.now() - saveStart;
      const saveEnd = Date.now();
      const refreshWall = Date.now();
      const read = device.page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/vault" &&
          response.request().method() === "GET" &&
          response.request().timing().startTime >= refreshWall,
      );
      const refreshStart = performance.now();
      await device.page
        .getByRole("button", { name: "刷新密码库", exact: true })
        .evaluate((button) => {
          if (!(button instanceof HTMLButtonElement))
            throw new Error("Expected a real button.");
          if (button.disabled)
            throw new Error("Cannot benchmark a disabled button.");
          button.click();
        });
      const readResponse = await read;
      expect(readResponse.request().timing().startTime).toBeGreaterThanOrEqual(
        refreshWall,
      );
      expect(readResponse.status()).toBe(200);
      await expect(
        device.page.getByRole("button", { name: "刷新密码库", exact: true }),
      ).toBeEnabled();
      await expect(
        device.page
          .getByRole("region", { name: "账号详情", exact: true })
          .getByText(note, { exact: true }),
      ).toBeVisible();
      const refreshMs = performance.now() - refreshStart;
      const refreshEnd = Date.now();
      const received = accountVaultSchema.parse(await readResponse.json());
      expect(
        received.objects.filter((object) => object.kind === "record"),
      ).toHaveLength(1000);
      expect(received.vaultRevision).toBe(result.vaultRevision);
      samples.push({
        iteration,
        saveMs,
        refreshMs,
        vaultRevision: result.vaultRevision,
        objectCount: received.objects.length,
        saveWire: wire(primaryResponses, saveWall, saveEnd),
        refreshWire: wire(secondaryResponses, refreshWall, refreshEnd),
      });
    }
    const profile = await profileRefresh(device.page);
    const report = {
      system,
      measuredAt: new Date().toISOString(),
      method:
        "Each sample starts immediately before activating the actual save/refresh button and ends when the acknowledged plaintext appears. DOM button activation avoids an OS focus change starting an extra automatic refresh. Setup, fixture encryption, Node parsing and the profile are outside samples. Save and second-device refresh alternate. Browser crypto, cookie auth, HTTP, D1 and full snapshot decryption remain real.",
      dataset: {
        records: 1000,
        initialVaultRevision: before?.vaultRevision,
        initialObjects: before?.objects.length,
      },
      samples,
      failures,
      save: summary(samples.map((sample) => sample.saveMs)),
      explicitRefresh: summary(samples.map((sample) => sample.refreshMs)),
      profile,
      limits:
        "Local Chromium/HTTPS/workerd D1 only. No physical iPhone or deployed D1 latency conclusion. Wire timings and separate trace are retained so network/Worker/UI attribution can be checked rather than inferred from a single total.",
    };
    await writeFile(
      `${output}/samples.json`,
      `${JSON.stringify(report, null, 2)}\n`,
    );
    await evidence(device.page, "performance", "verified-1000-records");
    expect(report.save.medianMs).toBeLessThanOrEqual(2000);
    expect(report.explicitRefresh.medianMs).toBeLessThanOrEqual(2000);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
    await writeFile(
      `${output}/failed-samples.json`,
      `${JSON.stringify({ system, samples, failures }, null, 2)}\n`,
    );
    throw error;
  } finally {
    await device.context.close();
  }
});
