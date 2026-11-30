import { describe, expect, it } from "vitest";
import {
  exportDemoBackup,
  parseDemoBackup,
} from "../../../src/adapters/demo/backup";
import {
  createDemoData,
  DEMO_MASTER,
  DEMO_RECOVERY,
} from "../../../src/adapters/demo/seed";
import {
  createDemoService,
  DemoConflict,
} from "../../../src/adapters/demo/service";
import { generatePassword } from "../../../src/core/domain/password";
import {
  csvFor,
  RETENTION_MS,
  type RecordDraft,
  selectRecords,
  vaultDataSchema,
  websiteHref,
  withoutFolder,
} from "../../../src/core/domain/vault";

function draft(name = "新账号"): RecordDraft {
  return {
    name,
    username: "new@example.com",
    password: "Demo-secret!",
    website: "https://mail.example.com",
    notes: "",
    folderId: null,
    favorite: false,
  };
}
const current = () => true;
function service() {
  return createDemoService({ delayMs: 0 });
}

describe("vault domain", () => {
  it("searches Unicode names, websites, and usernames while excluding trash", () => {
    const data = createDemoData();
    expect(
      selectRecords(data, "all", "  LIN.READER ").map((item) => item.id),
    ).toEqual(["reading"]);
    expect(selectRecords(data, "all", "个人").map((item) => item.id)).toEqual([
      "mail",
    ]);
    expect(selectRecords(data, "all", "forum")).toHaveLength(0);
    expect(selectRecords(data, "trash", "forum")).toHaveLength(1);
    expect(
      vaultDataSchema.safeParse({
        ...data,
        records: [{ ...data.records[0], id: "../invalid" }],
      }).success,
    ).toBe(false);
    expect(selectRecords(data, "favorites", "")).toHaveLength(2);
  });
  it("removes a folder without removing accounts, including trashed accounts", () => {
    const data = createDemoData();
    const result = withoutFolder(data, "work");
    expect(result.records).toHaveLength(data.records.length);
    expect(
      result.records.filter((record) => record.folderId === "work"),
    ).toHaveLength(0);
    expect(result.folders.map((folder) => folder.id)).toEqual(["personal"]);
  });
  it("rejects duplicate IDs, orphan folders, empty names and missing passwords", () => {
    const data = createDemoData();
    expect(
      vaultDataSchema.safeParse({
        ...data,
        records: [...data.records, data.records[0]],
      }).success,
    ).toBe(false);
    expect(vaultDataSchema.safeParse({ ...data, folders: [] }).success).toBe(
      false,
    );
    expect(
      vaultDataSchema.safeParse({
        records: [{ ...data.records[0], name: " ", password: "" }],
        folders: data.folders,
      }).success,
    ).toBe(false);
  });
  it("exports only active records and neutralizes spreadsheet formulas", () => {
    const data = createDemoData();
    data.records[0].name = '=HYPERLINK("evil")';
    const csv = csvFor(data);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toContain("旧论坛");
    expect(csv).toContain('"lin@example.com"');
  });
  it("uses only enabled password categories and includes every enabled category", () => {
    const password = generatePassword(64, [
      "lower",
      "upper",
      "digits",
      "symbols",
    ]);
    expect(password).toHaveLength(64);
    for (const pattern of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/])
      expect(password).toMatch(pattern);
    expect(generatePassword(20, ["digits"])).toMatch(/^\d{20}$/);
    expect(() => generatePassword(20, [])).toThrow();
    expect(() => generatePassword(7, ["lower"])).toThrow();
  });
});

describe("memory-only demo service", () => {
  it("keeps multiple accounts for the same site and increments revisions", async () => {
    const demo = service();
    const data = await demo.save(
      draft(),
      "second-mail",
      null,
      "normal",
      current,
    );
    expect(data.records[0]?.id).toBe("second-mail");
    expect(
      data.records.filter(
        (record) => record.website === "https://mail.example.com",
      ),
    ).toHaveLength(2);
    const changed = await demo.save(
      draft("修改名称"),
      "second-mail",
      1,
      "normal",
      current,
    );
    expect(
      changed.records.find((record) => record.id === "second-mail")?.revision,
    ).toBe(2);
  });
  it("fails offline without changing the stored snapshot", async () => {
    const demo = service();
    const before = demo.snapshot();
    await expect(
      demo.save(draft(), "new", null, "offline", current),
    ).rejects.toThrow("断网");
    expect(demo.snapshot()).toEqual(before);
  });
  it("returns current and local versions rather than silently overwriting", async () => {
    const demo = service();
    await expect(
      demo.save(draft("我的修改"), "mail", 1, "conflict", current),
    ).rejects.toBeInstanceOf(DemoConflict);
    expect(
      demo.snapshot().records.find((record) => record.id === "mail")?.name,
    ).toBe("个人邮箱");
    const incoming = demo
      .snapshot()
      .records.find((record) => record.id === "mail");
    expect(incoming?.revision).toBe(2);
    await expect(
      demo.save(draft(), "mail", 1, "normal", current),
    ).rejects.toBeInstanceOf(DemoConflict);
    const result = await demo.save(
      draft("明确保留我的修改"),
      "mail",
      2,
      "normal",
      current,
    );
    expect(result.records.find((record) => record.id === "mail")?.name).toBe(
      "明确保留我的修改",
    );
  });
  it("does not commit a delayed operation after the unlock session changes", async () => {
    const demo = service();
    const before = demo.snapshot();
    let valid = true;
    const pending = demo.save(draft(), "late", null, "normal", () => valid);
    valid = false;
    await expect(pending).rejects.toHaveProperty("name", "AbortError");
    expect(demo.snapshot()).toEqual(before);
  });
  it("moves records to trash, restores them, and permanently removes them", async () => {
    const demo = service();
    await demo.mutate({ type: "trash", id: "mail" }, "normal", current);
    expect(selectRecords(demo.snapshot(), "all", "个人邮箱")).toHaveLength(0);
    expect(selectRecords(demo.snapshot(), "trash", "个人邮箱")).toHaveLength(1);
    await demo.mutate({ type: "restore", id: "mail" }, "normal", current);
    expect(selectRecords(demo.snapshot(), "all", "个人邮箱")).toHaveLength(1);
    await expect(
      demo.mutate({ type: "purge", id: "mail" }, "normal", current),
    ).rejects.toThrow("回收站");
    await demo.mutate({ type: "trash", id: "mail" }, "normal", current);
    await demo.mutate({ type: "purge", id: "mail" }, "normal", current);
    expect(demo.snapshot().records.some((record) => record.id === "mail")).toBe(
      false,
    );
  });
  it("expires trash at the thirty-day boundary", () => {
    const data = createDemoData();
    data.records[0].deletedAt = 100;
    const demo = createDemoService({
      initialData: data,
      now: () => RETENTION_MS + 100,
    });
    expect(demo.snapshot().records.some((record) => record.id === "mail")).toBe(
      false,
    );
  });
  it("requires master password for unlock and preserves data through recovery", async () => {
    const demo = service();
    const before = demo.snapshot();
    await expect(demo.unlock("wrong", "normal", current)).rejects.toThrow(
      "主密码",
    );
    await expect(
      demo.recover("wrong", "new-master-123", "normal", current),
    ).rejects.toThrow("恢复密钥");
    await demo.recover(DEMO_RECOVERY, "new-master-123", "normal", current);
    await expect(demo.unlock(DEMO_MASTER, "normal", current)).rejects.toThrow();
    expect(await demo.unlock("new-master-123", "normal", current)).toEqual(
      before,
    );
  });
  it("invalidates the previous recovery path only after the new key is committed", async () => {
    const demo = service();
    await demo.replaceRecovery(DEMO_MASTER, "DEMO-NEW-KEY", current);
    await expect(
      demo.recover(DEMO_RECOVERY, "next-master-123", "normal", current),
    ).rejects.toThrow();
    await demo.recover("DEMO-NEW-KEY", "next-master-123", "normal", current);
    await expect(
      demo.unlock("next-master-123", "normal", current),
    ).resolves.toHaveProperty("records");
  });
  it("keeps the current vault intact on a failed or stale restore", async () => {
    const demo = service();
    const before = demo.snapshot();
    const revision = demo.revision;
    await expect(
      demo.replace(
        { records: [], folders: [] },
        revision,
        "corrupt-backup",
        current,
      ),
    ).rejects.toThrow();
    expect(demo.snapshot()).toEqual(before);
    await demo.mutate({ type: "favorite", id: "mail" }, "normal", current);
    await expect(
      demo.replace({ records: [], folders: [] }, revision, "normal", current),
    ).rejects.toThrow("已变化");
    expect(demo.snapshot().records).toHaveLength(before.records.length);
  });
});

describe("explicitly unencrypted demo backup", () => {
  it("round-trips folders, favorites and trash, rejecting incorrect passphrases", async () => {
    const data = createDemoData();
    const text = await exportDemoBackup(data, "backup-pass-123");
    expect(text).toContain("UNENCRYPTED_DEMO_DATA_ONLY");
    expect(await parseDemoBackup(text, "backup-pass-123")).toEqual(data);
    await expect(parseDemoBackup(text, "wrong")).rejects.toThrow("口令");
  });
  it("rejects corruption and orphan references before replacing anything", async () => {
    const data = createDemoData();
    const text = await exportDemoBackup(data, "backup-pass-123");
    await expect(
      parseDemoBackup(
        text.replace("个人邮箱", "被篡改的邮箱"),
        "backup-pass-123",
      ),
    ).rejects.toThrow("损坏");
    await expect(
      parseDemoBackup("not JSON", "backup-pass-123"),
    ).rejects.toThrow("JSON");
  });
});

describe("websiteHref", () => {
  it("补全缺失协议的网址为 https", () => {
    expect(websiteHref("example.com")).toBe("https://example.com/");
    expect(websiteHref("  example.com/path?q=1 ")).toBe(
      "https://example.com/path?q=1",
    );
  });

  it("保留完整的 http(s) 网址", () => {
    expect(websiteHref("https://mail.example.com")).toBe(
      "https://mail.example.com/",
    );
    expect(websiteHref("http://example.com:8080/a/b")).toBe(
      "http://example.com:8080/a/b",
    );
  });

  it("拒绝非 http(s) 协议与无法解析的内容", () => {
    expect(websiteHref("javascript:alert(1)")).toBeNull();
    expect(websiteHref("ftp://example.com")).toBeNull();
    expect(websiteHref("just some text")).toBeNull();
    expect(websiteHref("")).toBeNull();
    expect(websiteHref("   ")).toBeNull();
  });
});
