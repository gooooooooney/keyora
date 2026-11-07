# Keyora

中文私人密码库。P02 提供完整虚构数据体验流程和 Cloudflare 工程基础。演示只使用虚构账号，请勿输入真实密码。

## 本地运行

需要 Node.js 24 或更新版本，以及 pnpm 12.18.0。

```sh
npm install -g pnpm@12.18.0
pnpm install --frozen-lockfile
pnpm dev
```

打开 `http://localhost:5173`。无需 Cloudflare 登录、数据库或邮件凭据。使用已填入的演示主密码，点击 **解锁密码库**。顶部 **演示场景** 可以注入错误，也可以重置全部虚构数据。手动或闲置锁定清除界面中的记录、搜索和草稿，刷新重置整个内存演示。

已包含账号新增与编辑、搜索、复制、收藏、文件夹、回收站、密码生成、首次建库、恢复密钥、设置、备份校验和整体替换。顶部演示场景提供只读模拟设备视图。认证、同步和备份安全能力仍然是模拟。

初始演示主密码为 `demo-master-2026`，邮箱验证码为 `123456`。`lin@example.com` 是已有演示账户，`new@example.com` 用于首次创建。两个邮箱均不会收到真实邮件。演示备份 JSON 明确标注未加密，请勿输入或导出真实秘密。

## 检查实现

```sh
pnpm check
pnpm test:unit
pnpm test:integration
pnpm test:boundaries
pnpm build
pnpm exec playwright install --with-deps chromium webkit
pnpm test:e2e
```

`test:integration` 在本地 Workers 运行时执行真实 Hono 请求。`test:boundaries` 构建临时错误依赖图，确认浏览器不能加载 Worker 模块，正式入口不能加载演示模块。

`test:e2e` 自动启动并关闭构建预览服务。测试会使用 4173 端口，因此不要同时运行另一个预览或浏览器测试进程。运行前先执行 `pnpm build`。覆盖桌面 Chromium、手机 Chromium 和手机 WebKit 视口。WebKit 自动化不等于真实 iPhone 验收。

## 构建不同入口

```sh
pnpm build
pnpm preview
```

默认构建包含演示。`preview` 使用本地 Workers 运行时，地址为 `http://localhost:4173`。

```sh
pnpm build:production
pnpm preview
```

正式构建只显示未开放说明，不包含演示数据或解锁入口。两种构建输出到同一个 `dist`，后一种覆盖前一种。运行浏览器演示测试前，重新执行 `pnpm build`。

仓库未配置自动部署。CI 只执行检查、测试和构建。Cloudflare 资源、真实认证、D1 业务数据和安全能力在后续阶段接入。

## API 与文档

- `GET /api/health` 返回服务状态。
- 未实现的 API 返回 JSON 404，包括浏览器直接导航请求。
- [产品要求](docs/PLAN.md)。
- [架构方案](docs/ARCHITECTURE.md)。
- [实施计划](docs/IMPLEMENTATION_PLAN.md)。

## 审阅与复验 P02

运行 `pnpm build` 和 `pnpm preview` 后，可另开终端执行以下命令。

```sh
node scripts/capture-p02.mjs
node scripts/measure-search.mjs
```

第一条命令生成浅色、深色、手机截图和流程录屏。第二条通过正常备份还原界面装入 1000 条虚构记录，验证搜索的本地交互预算。结果保存在被 Git 忽略的 `artifacts/P02`。两个探针顺序运行。

[P02 验收记录](docs/P02_VERIFICATION.md) 包含本轮结果与限制。
