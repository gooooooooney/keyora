# P04 邀请制密码登录验证

2026-11-09 当前状态。P04 功能已实现并部署，PR #5 已通过当前提交 CI 和独立 Codex 审阅后合并，合并提交为 `69ebecf`。已按用户授权启动 P05。本文描述当前结果，历史 OTP 方案不用于密码登录验收。

## 功能与部署

管理员按邮箱创建普通账户并生成一次性显示的初始密码。用户使用密码登录并自行改密，不接入邮件服务或 Turnstile。初始密码保护存储，公开注册关闭。普通用户不能邀请、提权或进入管理页面。

登录后管理员与普通用户共用 `/vault` 首页。改密与设备退出位于 `/account/security`，管理员邀请位于 `/admin/users`。确认密码不一致时，字段旁显示错误并阻止提交。密码库保持锁定，尚不能创建、解锁或存储记录。

正式站点为 `https://keyora.gooney.app`，使用独立 P04 Worker 与 D1。管理员已在远程数据库初始化。最新导航修复的 Worker 版本为 `17130c8f-e1e5-4efc-b376-720ae00b8ab4`，详见 [部署记录](P04_DEPLOYMENT.md)和 [导航修复](P04_NAVIGATION_FIX.md)。P03 测试站点仍独立保留。

[最新线上报告](evidence/p04-navigation/remote/verification.json)记录九组通过。覆盖真实管理员与成员登录、Secure/HttpOnly/SameSite Cookie、跨站请求拒绝、成员越权拒绝、旧密码失效、其他设备会话撤销、共同首页与导航、字段旁错误、退出和测试账户停用。使用真实 HTTPS、Better Auth 和远程 D1，没有替代账户接口。

用户已自行修改管理员密码。后续验证不得重置实际密码、沿用失效密码或撤销用户正在使用的会话。敏感凭据不进入源码、测试、迁移或报告。

## 本地验证

当前基线 `79507d8` 已复跑以下检查。

- `pnpm check` 通过。
- `pnpm test:unit` 的 23 项测试通过。
- `pnpm test:integration` 的 31 项测试通过，其中认证 10 项。
- `pnpm test:vectors` 的 4 项协议向量通过。
- `pnpm build:p04` 通过。
- `pnpm test:e2e:auth` 的 Chromium、WebKit 共 12 项页面测试通过。

Workers/D1 集成测试运行真实 Better Auth、密码校验和本地 D1。覆盖权限、重复邀请不改密、创建失败整批回滚、禁用账户、改密与会话撤销、Origin 和限流。

本地页面测试替代认证 HTTP，只证明交互。远程真实认证证据单列，不能混同。

## CI 收尾

最新失败的 [GitHub CI](https://github.com/gooooooooney/keyora/actions/runs/42570551720)在首条认证集成测试超过默认 5 秒超时，另外 30 项集成测试通过。不能把本地通过记成 CI 已通过。

诊断确认首次请求包含测试运行器对延迟加载的认证服务及依赖的编译和初始化。修复将服务模块加载移入 `beforeAll`，与数据库和密码 fixture 初始化放在一起。保持原测试超时、真实密码校验及全部断言，不修改生产认证代码。

复现、诊断、修复验证和独立审阅统一归档到 [P04 收尾记录](P04_CLOSEOUT.md)。修复后的 CI 已通过，独立 Codex 执行审阅为 PASS+NOTES，合并结果见收尾记录。

## 交互证据

[线上共同首页](evidence/p04-navigation/remote/vault-home.png)、[线上账户安全页](evidence/p04-navigation/remote/account-security.png)与 [WebKit 字段错误](evidence/p04-navigation/review/webkit-mismatch.png)对应最新导航。

[密码登录录屏](evidence/p04-password/review/flow.mp4)记录错误登录、邀请和改密，但早于导航修复。当前导航由最新截图与 12 项页面测试补充证明，不将旧视频冒充新页面录制。

用户本轮明确授权经独立审阅后合并。Claude 与 Grok provider 被禁用，用户另行允许使用未参与修改的 Codex 子代理进行独立执行与审阅。这不等于完成跨模型安全审查。

## 保留的未完成项

- 远程 D1 认证并发、故障注入与认证 API 区域性能尚未验证。
- P03 真机性能、最终 KDF 参数冻结仍待完成。
- 完整独立安全评审属于 P07，仍阻断真实密码数据开放。
- P05 的真实密文密码库、解锁与同步尚未接入。

上述项保持未完成。用户已授权继续虚构数据开发，不以部署成功或代码合并替代这些验收。

## 重跑

```sh
pnpm check
pnpm test:unit
pnpm test:integration
pnpm test:vectors
pnpm build:p04
pnpm test:e2e:auth
```

本地真实管理员检查入口见 [认证协议](AUTH_PROTOCOL.md)，需要私密密码文件。本轮收尾不需要读取或修改实际管理员凭据。
