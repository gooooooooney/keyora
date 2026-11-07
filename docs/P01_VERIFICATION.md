# P01 验收记录

2026-11-06 在 `feat/p01-foundation` 上完成本地验证。基线为 `ccb3f7c129f90211143aef224aaf92aa2aa62329`，该提交只有 README、图标和 PRD，没有应用或健康接口。

## 已实现范围

React、Vite、Hono 与 Workers 本地运行链路已建立。演示提供虚构账号浏览、显示密码、移除示例、锁定与重置。刷新始终从锁定状态开始。

`locked` 状态没有记录字段。`unlocked` 状态持有当前虚构记录。演示入口与正式入口在构建时选择，正式入口目前只显示未开放说明。

D1、邮件、真实账户、真实加密和远程同步没有接入。P01 配置检查拒绝意外添加远程数据与邮件 binding。

## 本地检查结果

| 检查 | 实际结果 |
|---|---|
| `pnpm install --frozen-lockfile` | 原目录与全新临时目录均通过 |
| `pnpm check` | 格式、lint、TypeScript 与浏览器依赖图通过 |
| `pnpm test:unit` | 4 项通过，覆盖锁定清理、重置与重复事件 |
| `pnpm test:integration` | 5 项通过，在本地 Workers 运行时验证真实 Hono 响应 |
| `pnpm test:boundaries` | 2 个错误依赖图构建被拒绝，1 个合法演示构建通过 |
| `pnpm build:production` | 构建通过，浏览器显示未开放说明，产物没有示例账号或演示解锁入口 |
| `pnpm build` | 演示构建通过 |
| `pnpm test:e2e` | 18 项通过，桌面 Chromium、手机 Chromium、手机 WebKit 各 6 项 |
| `pnpm dev` | 本地开发入口可运行，健康接口 200，未知 API 为 JSON 404 |
| UI 机械检测 | `impeccable detect --json src/web/app` 返回空发现列表 |

浏览器测试覆盖演示提示、无横向溢出、深层路由、刷新清理秘密、手动锁定、恢复示例、API 导航和无外部请求。WebKit 运行在 Linux 自动化环境，不等同于真实 iPhone Safari。

## 对照 P01 十个现场场景

| 场景 | 证据 |
|---|---|
| 1. 基线与新增应用 | 基线文件清单、当前构建与浏览器测试 |
| 2. 桌面常驻演示提示 | [桌面截图](evidence/p01/desktop.png) |
| 3. 手机无横向溢出 | [手机截图](evidence/p01/mobile.png) 与三个浏览器项目断言 |
| 4. 详情刷新重新锁定 | `foundation.spec.ts` 的 deep route 场景与录屏 |
| 5. 重置恢复初始示例 | `foundation.spec.ts` 的 reset 场景与录屏 |
| 6. 未知 API 为 JSON 404 | Workers 集成、真实浏览器导航与录屏末尾 |
| 7. 浏览器不能间接导入 Worker | [真实负向构建输出](evidence/p01/build-boundaries.log) |
| 8. SPA 深层路由 | `/vault/items/mail` 在构建预览中直接打开并完成解锁 |
| 9. 正式入口隔离演示 | 负向构建输出与正式产物浏览器检查 |
| 10. 不连接远程数据与邮件 | 配置检查、浏览器外部请求断言与无 binding 配置 |

代码依赖边界使用实际构建日志验收，不用页面截图替代编译器证据。

## 本地加载预算

使用构建后的演示和运行中的本地预览服务。每个样本使用全新 Chromium context，计时包括导航、资源加载、渲染、自动化等待、点击解锁，以及确认示例列表实际可见。

五次样本为 266、187、278、555、570 毫秒，中位数 278 毫秒，范围 187 至 570 毫秒，失败数为零。该路径满足提议的中位数 2 秒预算。

这是本地可用性预算探针，不是速度提升结论。基线没有可比较的应用或健康接口，不报告比值。探针包含浏览器执行和自动化调度开销，没有独立归因 CPU 瓶颈，不用于技术选型或优化结论。测试机为 2 核，测量前负载均值为 1.63、0.89、0.46，存在调度噪声。

[原始样本与环境](evidence/p01/performance.json)。可在 P01 提交 `9f8eba0` 上执行 `pnpm build` 并启动 `pnpm preview` 后运行当时的 `node scripts/capture-p01.mjs` 重跑。当前 P02 将探针迁移为 `scripts/capture-p02.mjs`。探针同时生成截图和录屏，只使用虚构数据。

## 审阅材料与剩余门槛

- [桌面密码库](evidence/p01/desktop.png)。
- [手机详情](evidence/p01/mobile.png)。
- [操作录屏](evidence/p01/flow.mp4) 展示解锁、查看、刷新锁定、移除示例、重置及 JSON 404。

实现选择 React reducer，当前两个状态与四类事件不需要外部全局状态库。使用编译与实际构建检查保护模块边界，避免只靠文档约定。

本地检查由当前执行者完成。技能指定的 Grok 和 Claude provider 当前不可用，没有跨模型审查结论。源码自查没有发现需要删除的叙述性注释或类型、lint 抑制，删除注释数为零。

交互截图和录屏等待用户审阅。远程 CI 的实际状态以 PR 为准。当前没有执行合并、生产部署、付费服务开通或真实密码开放。
