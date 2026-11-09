2026-11-09 后续已获用户授权部署至 https://keyora.gooney.app，线上八组检查通过，见 [P04 部署记录](P04_DEPLOYMENT.md)。以下保留本地实现阶段记录，远程状态以部署记录为准。

# P04 邀请制密码登录验证

2026-11-09 用户调整需求。管理员按邮箱创建账户并生成初始密码，用户使用密码登录并自行改密。本轮替换前一版邮件验证码方案，无邮件服务和 Turnstile 依赖。

## 当前结果

本地超级管理员 gooney.me@gmail.com 已通过私密输入完成初始化。独立脚本使用实际本地数据库验证了该账号的登录、superadmin 权限、密码库锁定和退出。报告不包含密码或 cookie。没有初始化或部署远程管理员。

- `pnpm check` 通过。
- Workers/D1 集成测试 31 项通过，其中新的认证测试 10 项通过。
- 单元测试 23 项和协议向量 4 项通过。
- Chromium 与 WebKit 页面测试各两项通过。覆盖错误密码、管理员邀请与一次性初始密码显示、刷新锁定、改密、退出，以及普通用户不显示管理操作。
- P04 构建通过。

集成测试运行真实 Better Auth、Workers 测试运行时和本地 D1，未替代密码校验或数据库。它们验证普通用户越权拒绝、角色注入拒绝、禁用邀请、公开注册关闭、初始密码保护存储、重复邀请不重置密码、创建失败整批回滚、当前密码校验、旧密码失效、其他设备会话撤销、Origin 与限流。

页面测试替代账户 HTTP 响应，只证明页面行为，不作为远程端到端认证证据。截图和录屏使用虚构账号与虚构密码，不包含用户提供的初始密码。

最新证据位于 [evidence/p04-password](evidence/p04-password/)。此前 `evidence/p04` 的 OTP 日志和截图属于历史方案，不用于当前密码登录验收。

## 设计和执行

选择继续使用 Better Auth 的密码与会话能力，应用负责权限、原子创建和端点边界。未采用管理员插件的完整管理端点，避免引入本轮不需要的角色修改、模拟登录和账户删除能力。

Model the Domain 促成 superadmin/member 角色表与唯一超级管理员约束。Migrate Callers Then Delete Legacy APIs 促成同时删除邮件 OTP 接口、Turnstile 组件和邮件 binding。Prove It Works 促成对实际本地超级管理员和真实 Workers/D1 行为的验证。

吞吐检查如下。

- Blocking first steps。先核对 Better Auth 的 credential schema、密码接口和会话行为。
- Independent workstreams。账户、接口、页面和验证按文件划分，由一个执行者负责一致的协议。
- Shared mutable state。数据库测试按文件隔离，文件内重建虚构状态。用户指定的本地管理员只通过不改密的独立脚本检查。
- Smallest safe decomposition。一位执行者完成耦合的认证替换，注释检查交给同模型新代理。

默认 Grok 与 Claude provider 不可用，未执行并行设计或跨模型安全审查。独立注释检查未发现注释、suppression 或需要删除的内容，不将其称为安全审查。

## 重跑

```sh
pnpm check
pnpm test:unit
pnpm test:integration
pnpm test:vectors
pnpm build:p04
pnpm test:e2e:auth
```

本地真实管理员检查需要私密密码文件，入口见 [认证协议](AUTH_PROTOCOL.md)。初始密码不进入测试 fixture、迁移、源码或提交。

## 剩余门槛

- 远程 P04 数据库、管理员初始化、HTTPS 登录和部署尚未执行。
- 区域认证 API 性能预算和远程 D1 故障场景尚未验证，不用模拟器结果替代。
- 用户仍需审阅新的截图和录屏。PR 不自动合并。
- 独立安全审查仍是使用真实密码库数据前的门槛。P04 登录只进入锁定状态。

[管理员邀请截图](evidence/p04-password/review/webkit-invitation.png)与[改密截图](evidence/p04-password/review/chromium-locked.png)展示当前页面。[录屏](evidence/p04-password/review/flow.mp4)在错误登录、邀请成功和改密成功三个检查点各停留十秒供审阅。

一次录制期间误并行改写了 dist，刷新时加载了另一种构建，录制失败。原始记录保存在 recording-interrupted-build.log。随后改为构建、启动、录制顺序执行，不能把该失败归因于账户认证。页面认证 HTTP 仍由测试替代，真实本地管理员验证单独记录。
