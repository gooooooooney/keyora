# P04 账户认证协议

P04 让受邀邮箱使用验证码建立可撤销账户会话。邮箱登录不会解密密码库。P03 的加密、恢复和测试站点会话不参与正式账户认证。

## 组件和数据

使用锁定版本 Better Auth 1.7.18、Drizzle ORM 0.45.4、Workers 和 D1。`0002_p04.sql` 建立认证库使用的 user、session、account、verification 表，以及应用的 invites 和 auth_limits 表。旧 P03 表保持原样。认证表使用 `auth_` 前缀。

邀请邮箱由运维规范化为小写。只有 `invites.active = 1` 的邮箱可发送验证码、自动注册、建立会话或读取有效账户会话。停用邀请后，已有 cookie 也无法继续通过应用的会话检查。

验证码为六位随机数字，有效期五分钟，允许五次错误尝试。使用 Better Auth 的自定义保护存储，将验证码变为服务端 AUTH_SECRET 的 HMAC-SHA256。数据库保存保护值和尝试次数，不保存验证码明文。认证 Secret 必须至少 32 字符，并通过 Workers Secret 配置。

Better Auth 的 SQLite Drizzle adapter 使用单条 `DELETE … RETURNING` 消费验证码。D1 不支持交互事务，因此 adapter 关闭 transaction 包装，不把多个查询误称为事务。实际并发行为由 Workers/D1 集成测试验证。验证码验证成功后不恢复验证码。错误猜测恢复原到期时间并增加次数。并发失败可能使用户需要重新请求验证码，不会保证每次并发猜测都有可重试结果。

## 接口

所有接口位于 `/api/v1/auth`。只开放以下路径。库的其他注册、改邮箱、密码找回和验证码检查接口不对外开放。

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| GET | `/config` | 返回公开 Turnstile site key。 |
| POST | `/email-otp/send-verification-otp` | 仅支持 sign-in，检查邀请、Origin、限流和 Turnstile 后发送邮件。 |
| POST | `/sign-in/email-otp` | 检查相同边界，消费验证码并建立 HttpOnly 会话。响应不包含会话 token。 |
| GET | `/get-session` | 返回最小账户信息和 locked 状态，无有效会话时返回 null。 |
| POST | `/sign-out` | 撤销当前设备会话。 |
| POST | `/revoke-sessions` | 撤销此账户现存全部会话，包括当前会话。 |

请求体只接收邮箱、验证码和 sign-in 类型。请求与响应禁止包含主密码、恢复密钥或库密钥。OTP、cookie、原始错误和邮件正文不进入应用日志或 URL。库日志关闭，异常对外转换为脱敏错误。

每个来源每个公开端点十分钟最多三十次请求。邮箱发送一分钟一次，验证五分钟十次，另受五次验证码错误上限约束。计数通过 D1 单条条件 upsert 完成。Turnstile token 每个操作重新生成，服务端验证 success、hostname 和 login action。重发和失败也受限流约束。

Better Auth 会捕获发信回调异常。应用按请求记录投递失败，作废该验证码并返回 503，不能将邮件失败显示为已发送。邮件服务接受发送请求不代表收件箱投递成功，远程验收必须另行确认收件。

## 会话与浏览器

Cookie 使用 Secure、HttpOnly、SameSite=Strict，有效期七天。关闭 cookie session cache，不使用 KV 或其他会话缓存。D1 未启用读副本，查询使用主库，后续启用读副本前必须保留此保证。

所有 POST 必须携带与 AUTH_ORIGIN 完全一致的 Origin。拒绝 Sec-Fetch-Site=cross-site。认证库的 CSRF 检查继续启用。请求 URL 的 origin 也必须匹配，Web API 没有跨域授权。

会话查询每次读取数据库并检查邀请资格。撤销全部会话后，第二台设备的下一次会话查询返回 null，后续受保护操作返回 401。已下载数据不受远程撤销控制。

前端状态为 checking、login、verify、locked 和 unavailable。刷新查询账户会话，成功后仍处于 locked。所有账户请求失败均保留错误提示，前端不存储验证码、token 或密码库秘密。页面重获焦点时仅复查已登录账户，不能因切换到邮箱应用而丢失正在输入的验证码。

P04 不实现密码库创建、解锁或同步。正式页面不使用 P02 演示账户，也不接受 P03 测试访问码。

未来原生客户端需要单独定义设备凭据的交付、系统安全存储和撤销协议。当前接口只支持同源 Web cookie，不承诺可直接供原生客户端使用。

## 本地配置与远程接入

`pnpm build:p04` 和 `pnpm dev:p04` 使用独立的 `wrangler.p04.jsonc`。普通 demo 构建与 P03 测试配置保持独立。

本地技术验证先执行 `pnpm exec wrangler d1 migrations apply KEYORA_DB --local --config wrangler.p04.jsonc`。本地配置只指定数据库名称，不含远程数据库 ID，不能直接部署作为已配置环境。

用户已确认发件地址使用 login@gooney.app，已写入 P04 配置。发信域名接入和部署仍需另行确认。远程接入前需要独立 D1 的 ID、HTTPS origin、已接入 Cloudflare Email Service 的发信域名、Turnstile widget 和允许的 hostname。配置 AUTH_ORIGIN、AUTH_FROM、TURNSTILE_SITE_KEY，使用 Workers Secrets 配置 AUTH_SECRET 和 TURNSTILE_SECRET。保持各环境独立，不复用 P03 的访问和签名凭据。新部署需要明确授权，当前实现不部署或改变 DNS。

受邀邮箱通过参数化运维 SQL 加入 invites，不开放公开注册管理端点。auth_limits 在公开认证请求中清理已过期计数。上线前仍需设置容量监控。迁移 0002 仅增加表，但认证库、schema 或配置变化后仍需重跑并发消费与撤销测试。

## 官方依据

- [Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) 定义插件和保护存储接口。
- [Drizzle adapter](https://better-auth.com/docs/adapters/drizzle) 定义 SQLite 适配与 schema 映射。
- [Cloudflare Email Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/) 定义原生 EMAIL.send binding。
- [Cloudflare 发信域名接入](https://developers.cloudflare.com/email-service/get-started/send-emails/) 说明接入前的 DNS 条件。

这些文档不是本账户已具备发信资格或真实邮件已投递的证据。当前验证范围见 P04_VERIFICATION.md。
