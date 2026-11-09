# P03 手机测试环境

2026-11-09 更新。用户将硬件性能测试移出本轮，由用户后续真机验证。Worker 与功能场景的最新补全记录见 [P03 功能补全](P03_FUNCTIONAL_COMPLETION.md)。下文保留前次验收的历史范围和结果。

目标是让手机通过 HTTPS 访问 Keyora，并实测客户端加密和 Cloudflare D1 读写。用户明确指定域名为 `kryora.gooney.app`，本轮授权包括创建独立数据库、配置域名和部署测试 Worker。

## 当前环境

- 地址为 `https://kryora.gooney.app`，使用 Cloudflare Worker Custom Domain 和 HTTPS。
- Worker 为 `keyora-p03-test`，数据库为独立的 `keyora-p03-test`，binding 为 `KEYORA_DB`。
- 数据库 ID 为 `94ca99f8-2dd4-47d9-b23d-2f4df505c56e`，已在远程应用 `0001_p03.sql`。
- Worker 使用 `wrangler.p03.jsonc`，常规演示和正式入口配置仍由 `wrangler.jsonc` 管理。
- 部署版本和环境元数据见 [deployment.json](evidence/p03-remote/deployment.json)，健康接口的真实 D1 查询结果见 [health.json](evidence/p03-remote/health.json)。

这是 P03 专用验收页。正式用户登录和个人密码库尚未开放。页面只使用自动生成的虚构数据，口令、原始密钥和明文备份均在浏览器中处理。数据库写入接口只接收协议密文和元数据。

## 手机操作

1. 在 Safari 或 Chrome 打开聊天中提供的专用测试链接。链接中的访问码片段不会发送给服务器，页面接收后会从地址栏移除它。
2. 点击“开始真实环境测试”，保持页面打开，等待五项结果。
3. 点击“下载设备测试报告”。报告包含浏览器信息、各项结果和单次派生与封装耗时，不包含访问码、口令或密钥。

测试依次执行正确口令与错误口令解锁、加密备份恢复、远程密文写入与读取、同旧版本并发提交，以及 100 条密文分块恢复和代次切换。请求重试必须返回相同结果，并发失败必须实际返回 HTTP 409，网络失败不能充当版本冲突通过。

派生与封装耗时测量包含 Argon2id、HKDF 和密钥封装，是当前设备单次操作的兼容性记录。它不等于纯 KDF 的微基准，不用于冻结产品参数或证明峰值内存满足预算。用户已提交一份 iPhone Safari 执行报告，五项通过，单次派生与封装记录为 151 ms。用户随后确认机型为 iPhone 17 Pro Max，[设备信息](evidence/p03-final/iphone-device.json)与原始报告分开保存。

## 访问和会话

测试 API 同时要求测试访问码与 HttpOnly、Secure、SameSite=Strict 的签名浏览器会话。写请求校验 Origin，每个浏览器会话使用独立的虚构账户和 vault。账户归属由签名 cookie 决定，客户端不能通过请求字段选择另一个账户。

访问码保存为 Cloudflare Secret `P03_ACCESS_TOKEN`。会话签名使用独立的服务端 Secret `P03_SESSION_SECRET`，不会发送给浏览器。二者缺失或配置为相同值时测试 API 返回 503。开发机上的访问码私有副本位于 `/root/.config/keyora/p03-access-token`，本地 `.dev.vars` 和 Playwright 会话输出被 Git 忽略。公开前端资源已检查不包含这些 Secret。访问码仅用于测试环境访问，不能当作正式账户认证。

测试页和 API 不提供任意用户明文编辑能力，但每次成功测试会在独立 D1 中保留虚构记录及退休代次。本轮没有删除现有数据或修改其他项目数据库。

## 本地构建和部署

```sh
pnpm check
pnpm test:unit
pnpm test:integration
pnpm test:p03:acceptance
pnpm test:vectors
pnpm deploy:p03
```

远程迁移使用以下命令。首次部署前需分别配置 `P03_ACCESS_TOKEN` 和 `P03_SESSION_SECRET`，不能将它们写进 Wrangler 配置或前端源码。

```sh
wrangler d1 migrations apply KEYORA_DB --remote --config wrangler.p03.jsonc
```

本地 P03 开发使用 `pnpm dev:p03`，本地迁移使用相同配置加 `--local`。普通 build 不会部署，也不会应用远程迁移。`deploy:p03` 先执行 P03 构建，再部署生成的 P03 配置，避免误用最后一次 demo 或 production 构建的客户端产物。

## 验证证据

以下为部署时的验证记录，最新复核见 [P03 最终复核](P03_FINAL_VERDICT.md)。当时本地 Biome、TypeScript 和依赖边界检查通过。23 项单元测试、17 项集成测试、3 项固定向量和 13 项验收用例通过，共 56 项。三个新增 HTTP 用例验证访问码、Origin、签名会话隔离、使用已知访问码伪造 cookie 的拒绝和缺失对象更新的 HTTP 409 行为。demo、production 和 P03 构建均通过，真实构建的导入边界检查通过。

复核中发现初版把测试访问码同时用作会话签名密钥。新增反例用已知访问码伪造 cookie，初版返回 200，应返回 401。改为独立服务端签名 Secret 后，该用例和全部集成用例通过。此修正在交付测试链接前部署，没有真实用户数据参与。

T3 预览两次因 root 下的 Chrome sandbox 无法启动而失败，之后改用 Playwright CLI。安装了 CLI 所需的 WebKit 运行时后，线上五个检查在 Linux WebKit 手机仿真中全部通过。402px 视口没有横向溢出，下载按钮已实际生成设备报告。

- [线上浏览器检查](evidence/p03-remote/mobile-browser.log)记录五项通过和视口。
- [下载的 WebKit 报告](evidence/p03-remote/webkit-report.json)来自页面的真实下载按钮。
- [用户提交的 iPhone Safari 报告](evidence/p03-remote/iphone-report.json)记录五项通过和单次派生与封装 151 ms，原始文件原样归档。
- [远程 D1 汇总查询](evidence/p03-remote/database.json)确认数据确实存入远程数据库，包含当前和退休代次。
- [手机视口截图](evidence/p03-remote/mobile.png)记录渲染结果。
- [桌面截图](evidence/p03-remote/desktop.png)和[手机操作录屏](evidence/p03-remote/phone.webm)供交互审阅。

浏览器控制台中的 HTTP 409 来自预期的过期版本冲突。测试要求一个请求成功、另一个实际返回 409，并核对库版本只增加一次。

WebKit 仿真与用户手机报告分别保存。用户报告补上一次真实手机执行的证据，用户随后确认机型为 iPhone 17 Pro Max，但仍没有多次样本或峰值内存记录。已验证的线上路径也不等于远程 D1 所有故障注入和并发交错均已覆盖。最新复核已补充 Node、Chromium 和 WebKit 完整协议向量，以及远程失败回滚探针。P03 仍需 KDF Worker、完整设备性能预算和剩余现场证据。完整独立安全评审属于 P07，审查状态单列。

## 设计与执行记录

采用 figure-it-out 流程，顺序为权限与域名检查、独立资源准备、协议接口与页面、局部验证、部署、真实线上验证。严谨程度按连接真实远程资源处理，成功判定要求 HTTPS 可访问且实际浏览器完成 D1 读写。

数据结构沿用加密对象、快照和恢复代次。新增共享 HTTP schema 只描述测试接口。测试访问码不作为 vault 密钥，签名 cookie 只用于隔离诊断会话。比较过直接公开写接口和提前接入正式认证的方案，选择独立受访问码保护的验收 Worker，控制本轮范围。

吞吐检查采用一个执行者维护部署配置、接口和页面，避免共同修改远程资源。浏览器加密与 D1 操作通过共享 contracts 和 HTTP 连接，Worker 不导入客户端 WASM。独立检查批量执行，构建与部署顺序执行，只有新证据才记录验收进展。

Prove It Works 促成真实 HTTPS、D1 和浏览器验证。Boundary Discipline 与 Type System Discipline 促成 HTTP schema、Origin 和签名会话校验。Model the Domain 促成独立测试 Worker 与明确的测试结果状态。Make Operations Idempotent 促成线上验证 mutation、chunk 和 restore commit 重试。Build the Lever 促成可由手机直接运行并下载报告的测试页。Sequence Work into Verifiable Units 促成本地检查通过后再部署。

## Attention

独立跨模型审查未执行，配置的 Grok 和 Claude provider 不可用。用户提供的手机报告支持本次五项功能通过，不能代替完整性能验收或独立安全审查。
