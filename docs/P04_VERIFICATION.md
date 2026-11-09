# P04 本地实现与验证

目标是让受邀邮箱登录，并能撤销所有设备会话。当前已实现本地代码，完整 P04 验收尚未通过。真实发信、远程 D1 认证验证、真实 Turnstile 和区域性能预算仍待完成，不能将本地测试称为线上认证可用。

基线为已合并 P03 的 `ea46da9`。原工作区停在 P02，执行前已 fetch 并快进到最新 main。P03 功能补全已合并，硬件性能按此前用户决定留待真机验证，本轮没有将其标为完成。

## 设计和执行

沿用 React 页面、Hono 请求边界和 D1。P02 内存登录和 P03 测试签名会话保持独立。比较直接开放 Better Auth handler 与应用限制端点两种方案后，选择端点白名单，避免意外开放密码注册、验证码预检或修改邮箱。

Model the Domain 促成明确的前端账户状态和独立的邀请、凭据、账户、会话表。Type System Discipline 促成从 Zod schema 解析账户响应和验证码请求。Prove It Works 促成在真实 Workers 模拟运行时和本地 D1 中验证并发消费、刷新与撤销。

吞吐检查如下。

- Blocking first steps。先核对 P03、锁定认证库版本、验证 D1 adapter 与 OTP 实现。
- Independent workstreams。接口、页面与验收材料可以按文件划分，但由一个执行者顺序完成。
- Shared mutable state。每个测试文件使用独立 Workers/D1 测试实例，文件内清理虚构状态。构建和页面检查顺序运行。
- Smallest safe decomposition。一个执行者负责认证、页面和验证，避免 schema 与会话约定分叉。

默认 Grok 与 Claude provider 不可用。没有换 provider，没有声称完成并行设计、多模型审查或独立安全审查。代码复核由当前执行者完成，同模型的独立注释检查未发现注释或 suppressions。新增产品代码没有解释性注释、lint 或 TypeScript suppression。

## 可重跑命令

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test:unit
pnpm test:integration
pnpm test:vectors
pnpm build:p04
pnpm test:e2e:auth
pnpm build
pnpm test:e2e
```

Workers 集成测试使用真实 Better Auth 与本地 D1，只替代外部邮件投递和 Turnstile HTTP 响应。覆盖受邀登录、Secure/HttpOnly/Strict cookie、刷新锁定、两个设备会话撤销、并发一次性消费、保护存储、错误次数上限、过期、非受邀接口调用、库内邀请检查、邀请撤销、Origin、无效 Turnstile、429 和邮件失败脱敏。

浏览器测试运行正式页面，替代认证 HTTP 和 Turnstile script。它证明错误提示、重试、刷新锁定和退出交互，不证明浏览器到真实邮件服务的端到端认证。截图与录屏也属于此范围。正式客户端构建与演示入口隔离由既有构建边界检查验证。

## 剩余验收

- 用户已确认发件地址 login@gooney.app，并写入 P04 配置。本账户的发信域名与收件投递尚未验证。
- 尚未创建远程 P04 数据库、Turnstile widget 或部署 Worker。
- 尚未在远程 D1 上复跑认证并发消费与两设备撤销。
- 尚未测量排除邮件传输后的区域验证 API 预算，不提供模拟器速度作为替代。
- 界面截图需要用户审阅，合并与部署均未执行。
- 独立安全审查仍属于真实数据开放前的门槛。

## 本地结果

- `pnpm install --frozen-lockfile` 通过，未启用新的安装脚本。
- `pnpm check` 通过。
- 单元测试 23 项、集成测试 28 项、固定向量 4 项通过。
- P03 补充验收 13 项通过。
- P04 页面测试 Chromium 与 WebKit 各一项通过，外部认证 HTTP 由测试替代。
- 原有三种浏览器回归 92 项通过，既有 WebKit 剪贴板用例一项跳过。首次单 worker 执行被环境终止，保留中断日志，重跑使用三个 worker。
- 本地迁移 0001、0002 成功。P04 与 demo 构建及真实构建边界检查通过。

原始日志位于 [evidence/p04](evidence/p04/)。[登录截图](evidence/p04/review/chromium-login.png)、[失败截图](evidence/p04/review/chromium-error.png)与[锁定截图](evidence/p04/review/webkit-locked.png)用于检查正式页面交互，不作为真实邮件投递证据。

[交互录屏](evidence/p04/review/flow.mp4)展示错误验证码、成功锁定和退出。录制时在三个检查点各停留十秒供阅读，页面认证 HTTP 和 Turnstile 均由测试替代，不代表真实邮件投递。可使用 `KEYORA_P04_REVIEW_RECORDING=1 pnpm test:e2e:auth --project=chromium` 重录。

产品代码提交为 `3e24670`。证据提交只增加文档、截图、录屏和日志。录屏长度为 32.4 秒。
