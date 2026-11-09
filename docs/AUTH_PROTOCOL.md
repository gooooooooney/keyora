# P04 邀请制账户认证协议

用户在 2026-11-09 将 P04 改为管理员创建账户和初始密码，不使用邮件验证码。受邀人使用邮箱和初始密码登录，之后可以修改自己的登录密码。邮箱只是账户标识，不宣称已经完成邮箱所有权验证。

## 账户与权限

继续使用 Better Auth 1.7.18、Drizzle ORM 0.45.4、Workers 和 D1。密码哈希、密码校验、改密和会话 cookie 由 Better Auth 提供，不另写认证令牌系统。

`0002_p04.sql` 的认证表继续使用，`0003_p04_password.sql` 增加 auth_access。权限为 superadmin 和 member。数据库唯一索引保证最多一个超级管理员，每个用户每种凭据 provider 也只有一条账户记录。原 OTP verification 表保留以避免破坏迁移历史，当前没有可访问的 OTP 接口。

超级管理员从本地受控脚本初始化，没有公开 bootstrap 接口。用户指定的超级管理员邮箱为 gooney.me@gmail.com，初始密码通过私密文件输入，不写进源码、SQL 迁移、命令参数或日志。重复执行初始化只检查已有管理员，不重置密码。

管理员在页面填写邮箱，服务器生成 24 字节随机值并编码为 32 字符的初始密码。初始密码只返回本次创建响应，页面关闭或刷新后不再显示。数据库只保存认证库生成的密码哈希。管理员自行将初始密码交给受邀人，本应用不发邮件。

创建用户使用 D1 batch 同时写入 user、credential account、invites 和 auth_access。写入时再次检查创建者的超级管理员权限、有效会话和邀请资格，避免只依赖页面或先前读取结果。最终写入失败时整个批次回滚。重复邀请返回 409，不覆盖密码或重置现有账户。

## 接口

所有接口位于 `/api/v1/auth`，其他认证库端点不对外开放。

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| POST | `/sign-in/email` | 使用邮箱和登录密码建立会话，禁止自动注册。 |
| GET | `/get-session` | 从主库读取会话、有效邀请和权限，返回最小账户信息及 locked 状态，无有效会话返回 null。 |
| POST | `/change-password` | 校验当前登录密码，更新自己的密码，并撤销其他设备会话。 |
| POST | `/admin/invite` | 仅允许超级管理员创建普通用户，返回邮箱和本次生成的初始密码。 |
| POST | `/sign-out` | 退出当前设备。 |
| POST | `/revoke-sessions` | 退出此账户的全部现存设备会话。 |

公开注册、Email OTP、找回密码、修改邮箱、角色提升、密码重置及其他管理端点均不开放。普通用户不能通过提交 role 字段获得管理员权限。

登录密码与密码库主密码分别管理。P04 不接收密码库主密码、恢复密钥或明文记录，也不实现解锁。修改登录密码不会重新封装库密钥。

初始化兼容用户指定的七字符初始密码。应用生成的初始密码为 32 字符，用户自行设置的新登录密码要求 12 至 128 字符。改密需要当前密码，接口忽略不了此校验，也不能指定另一个 userId。

## 请求与会话边界

请求体上限为 2048 字节。输入通过 Zod 校验，邮箱 trim 后规范化为小写。每个 POST 必须通过精确 Origin 校验，拒绝 Sec-Fetch-Site=cross-site，并继续启用认证库的 CSRF 检查。

每个来源每个 POST 端点十分钟最多三十次请求。登录邮箱五分钟最多十次请求，管理员每小时最多创建三十次。D1 条件 upsert 实现计数，公开请求中清理过期计数。无邮件和 Turnstile 依赖，限流不依赖页面检查。

Cookie 使用 Secure、HttpOnly、SameSite=Strict，有效期七天。关闭 cookie session cache，不使用 KV 或其他会话缓存。D1 未启用读副本，查询走主库。停用邀请或移除权限后，下一次会话查询及受保护操作失效。以后启用读副本前必须保留主库撤销保证。

登录和改密响应剥离认证库返回的 token。认证响应设置 no-store。密码、初始密码、cookie、完整请求体和底层异常不进入应用日志或 URL。前端不将凭据写入任何浏览器持久存储，改密、退出或账户失效时清理受控密码状态。

D1 adapter 关闭交互事务包装。账户创建使用应用自己的 D1 batch。改密使用认证库现有行为，本地已验证正常成功、错误当前密码、旧密码拒绝和其他设备撤销；没有宣称穷尽数据库故障下的改密原子性。

## 本地初始化

先运行本地迁移，再从权限为 0600 的私密文件初始化超级管理员。

```sh
pnpm exec wrangler d1 migrations apply KEYORA_DB --local --config wrangler.p04.jsonc
node scripts/bootstrap-p04.mjs <email> <private-password-file>
node scripts/verify-p04-local-admin.mjs <email> <private-password-file>
```

初始化脚本默认连接本地 `.wrangler/state/v3`。用户已授权线上部署，显式追加 `remote` 时使用 wrangler.p04.deploy.jsonc 中的远程 D1 binding，不重置已有管理员。验证脚本检查实际本地管理员登录、角色、锁定状态和退出，凭据不进入报告。

本地 `.dev.vars` 设置 AUTH_SECRET 和 AUTH_ORIGIN。AUTH_SECRET 至少 32 字符，AUTH_ORIGIN 必须匹配访问地址。当前本地 origin 为 `https://localhost:4173`。使用 HTTPS 预览或开发环境，不能为了 HTTP 调试关闭 Secure cookie。P03 已有本地凭据保持原样，不能复用为认证签名密钥。

`pnpm build:p04` 和 `pnpm dev:p04` 使用独立的 wrangler.p04.jsonc。该配置没有远程数据库 ID，没有邮件 binding。用户在 2026-11-09 已授权远程初始化、迁移和部署，当前正式环境使用 wrangler.p04.deploy.jsonc，真实结果见 [P04 部署记录](P04_DEPLOYMENT.md)。

未来原生客户端的设备凭据交付、安全存储和撤销需要另行定义，目前仅支持同源 Web cookie。

## 官方依据

- [Better Auth Email and Password](https://better-auth.com/docs/authentication/email-password) 定义密码登录和关闭公开注册。
- [Better Auth 用户与账户](https://better-auth.com/docs/concepts/users-accounts) 定义当前密码校验和 changePassword。
- [Better Auth 会话](https://better-auth.com/docs/concepts/session-management) 定义改密时撤销其他会话。

当前版本的实际结果和缺口见 [P04 验证记录](P04_VERIFICATION.md)。

## 登录后的页面

管理员与普通用户均默认进入 `/vault`，不要求先更改密码。账户安全在 `/account/security`，管理员额外有 `/admin/users`。确认密码不一致时在确认框旁提示并阻止请求，各页面离开时清空表单状态。详见 [导航修复记录](P04_NAVIGATION_FIX.md)。
