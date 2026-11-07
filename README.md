# Keyora

中文私人密码库。P01 提供本地体验原型和 Cloudflare 工程基础。演示只使用虚构账号，请勿输入真实密码。

## 本地运行

需要 Node.js 24 或更新版本，以及 pnpm 12.18.0。

```sh
npm install -g pnpm@12.18.0
pnpm install --frozen-lockfile
pnpm dev
```

打开 `http://localhost:5173`。无需 Cloudflare 登录、数据库或邮件凭据。点击 **进入演示密码库** 浏览虚构账号。刷新或手动锁定会清除当前解锁状态。点击 **重置演示** 后重新进入，可恢复示例数据。

当前仅提供示例浏览、密码显示、示例移除、锁定和重置。完整新增、编辑、搜索、恢复和同步属于后续阶段。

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

`test:e2e` 自动启动并关闭构建预览服务。运行前先执行 `pnpm build`。覆盖桌面 Chromium、手机 Chromium 和手机 WebKit 视口。WebKit 自动化不等于真实 iPhone 验收。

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
