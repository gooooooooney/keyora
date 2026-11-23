# P04 UI 风格重制发布记录

2026-11-21，整体 UI 对齐 shadcn 官网经典默认风格（Geist 字体、经典圆角比例、h-9 控件、shadow-xs/sm、ring 焦点态），发布至正式环境 keyora.gooney.app。

同日追加：账号编辑/新增抽屉按 shadcn 最佳实践重做——桌面端从全屏贴边改为居中底部面板（720px 上限、圆角、阴影、拖拽把手），底部操作区改为 border-t 分隔、取消（outline、无图标）与保存（主色）右对齐，移动端按钮对分。Worker 版本 ID：`2b9adb60-ea71-418e-8bcf-52d3cad1735c`，冒烟 `/api/health` 正常、首页资产哈希 `index-Njsrk2sr.js`。

## 发布内容

- 仅客户端资产与样式令牌变更；Worker API、认证协议、D1 schema 均无改动。
- 字体自托管 Geist Variable / Geist Mono Variable（fontsource），Inter Variable 保留后备，无外部字体请求。
- 详细改动清单见 DESIGN.md（2026-11-21 条目）。

## 发布过程

1. `pnpm check` 通过（biome + tsc + 边界守卫）。
2. `wrangler d1 migrations list` 确认远程无待应用迁移（0001–0006 均已应用），未执行任何迁移。
3. `pnpm deploy:p04` 构建并部署成功。

- Worker 版本 ID：`c366287b-a9a6-4a37-a28a-17825e0dc90b`
- 域名：keyora.gooney.app（custom domain）
- 定时任务：保持每小时 `0 * * * *` 不变。

## 线上冒烟

1. `GET /api/health` 返回 `{"status":"ok","service":"keyora"}`。
2. 首页引用新资产哈希：`assets/index-CoJzwzH_.css`、`assets/index-DT5dnTj8.js`，确认新版本生效。
3. 真实 Chromium 打开登录页：卡片 `rounded-xl border shadow-sm`、输入框 `h-9`、主按钮黑色 `rounded-md`，Geist 字体渲染正常，控制台 0 错误（截图存于会话记录，页面不含任何凭据输入）。

## 回退

- 仅需回退 Worker：`pnpm exec wrangler rollback`（或 deployments 指定版本），客户端资产随版本回滚。
- 数据库无变更，无回滚需求。

## 边界

- 演示入口（keyora-p03-test）未重新部署，仍为旧样式；如需同步新风格另行发布。
- 未运行 `verify-p04-remote` 完整八组验收（无 API 变更，冒烟覆盖渲染与健康检查）；登录、建库、解锁、同步四项核心操作在下次例行检查时复核。
