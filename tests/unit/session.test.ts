import { describe, expect, it } from "vitest";
import { demoSessionReducer } from "../../src/adapters/demo/session";

describe("demo session", () => {
  it("holds no records before unlock or after lock", () => {
    const unlocked = demoSessionReducer({ kind: "locked" }, { type: "unlock" });
    expect(unlocked.kind).toBe("unlocked");
    expect(demoSessionReducer(unlocked, { type: "lock" })).toEqual({
      kind: "locked",
    });
  });

  it("resets removed examples and locks the session", () => {
    const original = demoSessionReducer({ kind: "locked" }, { type: "unlock" });
    const changed = demoSessionReducer(original, {
      type: "remove",
      id: "mail",
    });
    expect(
      changed.kind === "unlocked" &&
        changed.records.some((record) => record.id === "mail"),
    ).toBe(false);
    const reset = demoSessionReducer(changed, { type: "reset" });
    expect(reset).toEqual({ kind: "locked" });
    expect(demoSessionReducer(reset, { type: "unlock" })).toEqual(original);
  });

  it("does not modify data on a duplicate unlock", () => {
    const original = demoSessionReducer({ kind: "locked" }, { type: "unlock" });
    const changed = demoSessionReducer(original, {
      type: "remove",
      id: "mail",
    });
    expect(demoSessionReducer(changed, { type: "unlock" })).toEqual(changed);
  });

  it("ignores record mutations while locked", () => {
    expect(
      demoSessionReducer({ kind: "locked" }, { type: "remove", id: "mail" }),
    ).toEqual({ kind: "locked" });
  });
});
