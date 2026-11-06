import type { VaultRecord, VaultSession } from "../../core/domain/vault";

export type DemoAction =
  | { type: "unlock" }
  | { type: "lock" }
  | { type: "reset" }
  | { type: "remove"; id: string };

export function createDemoRecords(): readonly VaultRecord[] {
  return [
    {
      id: "mail",
      name: "个人邮箱",
      username: "lin@example.com",
      website: "mail.example.com",
      password: "Demo-mail-only!",
    },
    {
      id: "studio",
      name: "设计工作室",
      username: "lin.studio@example.com",
      website: "studio.example.com",
      password: "Demo-studio-only!",
    },
    {
      id: "reading",
      name: "阅读清单",
      username: "lin.reader",
      website: "reading.example.com",
      password: "Demo-reading-only!",
    },
  ];
}

export function demoSessionReducer(
  state: VaultSession,
  action: DemoAction,
): VaultSession {
  switch (action.type) {
    case "unlock":
      return state.kind === "locked"
        ? { kind: "unlocked", records: createDemoRecords() }
        : state;
    case "lock":
    case "reset":
      return { kind: "locked" };
    case "remove":
      return state.kind === "unlocked"
        ? {
            kind: "unlocked",
            records: state.records.filter((record) => record.id !== action.id),
          }
        : state;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
