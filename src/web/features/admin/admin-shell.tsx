import { ScrollText, ShieldCheck, Users, Wrench } from "lucide-react";
import { Route, Routes, useLocation, useNavigate } from "react-router";
import { Button } from "../../ui/button";
import { OpsPanel } from "./ops-panel";
import { OverviewAndLogs } from "./overview-and-logs";
import { UsersPanel } from "./users-panel";

const tabs = [
  { id: "overview", to: "/admin", label: "概览与日志", icon: ScrollText },
  { id: "users", to: "/admin/users", label: "用户管理", icon: Users },
  { id: "ops", to: "/admin/ops", label: "运维工具", icon: Wrench },
];

function AdminNotFound() {
  return (
    <section className="flex flex-col items-center gap-2 py-16 text-center">
      <p
        className="text-4xl font-semibold text-muted-foreground"
        aria-hidden="true"
      >
        404
      </p>
      <h2>页面不存在</h2>
      <p className="text-sm text-muted-foreground">
        该管理页面不存在，请使用上方导航。
      </p>
    </section>
  );
}

export function AdminShell({ currentEmail }: { currentEmail: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const active = tabs.find(
    (tab) => tab.to === pathname.toLowerCase().replace(/\/+$/, ""),
  );
  return (
    <section
      className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-5"
      aria-labelledby="admin-title"
    >
      <header className="flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col items-start gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1
              id="admin-title"
              className="text-2xl font-semibold tracking-tight"
            >
              管理后台
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2 py-0.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5" aria-hidden="true" />{" "}
              零知识脱敏视图
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            查看系统活动、管理受邀账户与执行维护。
          </p>
        </div>
        <div
          role="tablist"
          aria-label="管理后台导航"
          className="inline-flex w-fit max-w-full items-center gap-0.5 rounded-lg border border-border/60 bg-muted p-1"
          onKeyDown={(event) => {
            const index = active ? tabs.indexOf(active) : -1;
            const next = {
              ArrowRight: (index + 1) % tabs.length,
              ArrowLeft:
                index < 0
                  ? tabs.length - 1
                  : (index - 1 + tabs.length) % tabs.length,
              Home: 0,
              End: tabs.length - 1,
            };
            const key = event.key;
            if (
              key !== "ArrowRight" &&
              key !== "ArrowLeft" &&
              key !== "Home" &&
              key !== "End"
            )
              return;
            const tab = tabs[next[key]];
            if (!tab) return;
            event.preventDefault();
            document.getElementById(`admin-tab-${tab.id}`)?.focus();
            if (tab !== active) void navigate(tab.to);
          }}
        >
          {tabs.map(({ id, to, label, icon: Icon }, index) => (
            <Button
              key={id}
              id={`admin-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active?.id === id}
              aria-controls="admin-panel"
              tabIndex={active?.id === id || (!active && index === 0) ? 0 : -1}
              variant="ghost"
              size="sm"
              className="min-w-0 shrink gap-1 px-2 text-xs text-muted-foreground hover:text-foreground sm:text-sm aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-xs dark:aria-selected:bg-background"
              onClick={() => {
                if (active?.id !== id) void navigate(to);
              }}
            >
              <Icon
                className="hidden size-4 min-[400px]:block"
                aria-hidden="true"
              />
              {label}
            </Button>
          ))}
        </div>
      </header>
      <div
        id="admin-panel"
        role="tabpanel"
        aria-labelledby={active ? `admin-tab-${active.id}` : undefined}
        className="min-w-0"
      >
        <Routes>
          <Route index element={<OverviewAndLogs />} />
          <Route
            path="/users"
            element={<UsersPanel currentEmail={currentEmail} />}
          />
          <Route path="/ops" element={<OpsPanel />} />
          <Route path="*" element={<AdminNotFound />} />
        </Routes>
      </div>
    </section>
  );
}
