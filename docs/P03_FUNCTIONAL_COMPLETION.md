# P03 功能补全

目标是补齐 P03 协议与数据库验证功能，供用户后续自行进行真机测试。用户明确将硬件性能测试移出本轮范围。本文更新此前的验收结论，历史原始报告和性能数据不改写。

本轮功能验证通过。完整入口退出码为 0，61 项非浏览器测试通过，原有浏览器回归 92 项通过、1 项 WebKit 剪贴板权限自动化跳过，新增 P03 浏览器测试十项通过。硬件性能与最终参数冻结仍留待用户真机验证，不记为已完成。

## 执行边界

页面通过 `runP03Worker(token, onChange, signal)` 启动一次性专用 Worker。Worker 接收访问码，独立生成虚构密钥，在后台运行真实 Argon2id、HKDF、AES-GCM、备份与 D1 检查。页面只接收有 schema 校验的 progress、complete、error 消息。密钥、明文与访问码不会放入结果报告。

比较了两种结构。通用加密 RPC 需要为封装、解封装、对象和备份维护多组命令，并在线程间传递密钥。整套 P03 检查放入一个 Worker 可以保留现有协议模块，密钥也留在同一线程。本轮采用后一种结构，仅服务 P03 测试页。未来正式密码库接入属于后续阶段，不能据此宣称正式账户功能已经完成。

`p03-messages.ts` 定义消息 schema 和派生类型。`p03.worker.ts` 执行检查。`p03-runner.ts` 管理启动、校验、三分钟超时与退出。成功、取消、超时和运行失败均终止 Worker 并移除事件处理。页面卸载也取消后台任务。取消不撤回已经提交的虚构数据库操作，界面明确说明可以重新运行。

构建会生成独立 Worker 资源。Worker 构建和普通浏览器构建均执行导入边界守卫。`check-boundaries.mjs` 改为 ESM 检查，正确识别 Worker URL 使用的 `import.meta.url`。

## 功能覆盖

测试页从五组扩展为八组，覆盖原计划十条功能场景。

| 原计划场景 | 现有验证 |
| --- | --- |
| 真实加密最终结果 | 后台生成虚构密钥、加解密并比较结果；保留 demo 回归 |
| 正确及错误主密码 | 正确解封装与密钥比较，错误口令拒绝 |
| 恢复密钥与邮箱不能解密 | 正确恢复密钥成功，邮箱字符串拒绝 |
| 密文与 AAD 篡改 | 密钥版本、对象身份与密文修改均拒绝，损坏备份拒绝 |
| 并发旧版本 | 恰好一个成功、另一个实际返回 409，版本只增加一次 |
| 请求幂等与摘要 | 相同请求回执一致，不同内容复用请求 ID 返回 409 |
| 批次失败回滚 | 页面引发最后一组 INSERT 失败，再用同分块 ID 与原版本重试；本地集成测试继续在全部 SQL 边界注入失败 |
| 上传期间旧快照 | 完成上传但未提交时，当前快照完全不变 |
| 冻结后并发修改 | 过期恢复提交返回 409，保留新的编辑 |
| 旧代次拒写与快照一致 | 恢复后核对数量及密文解密，旧代次写入返回 409 且快照不变 |

分组上传故障检查预期一次 HTTP 500，不能用任意网络错误当作通过。此检查只使用新建的虚构暂存代次。

## 自动化入口

```sh
node scripts/verify-p03.mjs --complete
```

完整入口串行运行静态检查、所有模块测试、构建边界、production 与 demo 构建、原有浏览器回归，然后构建 P03、应用本地迁移并运行独立 P03 浏览器测试。不能在浏览器检查期间并行改写 `dist`。

P03 浏览器测试需要本地 `.dev.vars` 中不同的 `P03_ACCESS_TOKEN` 和 `P03_SESSION_SECRET`。CI 使用公开、仅供临时本地模拟器的虚构值，不使用线上访问凭据。测试实际运行 Chromium、WebKit 的专用 Worker，验证完整八组检查、报告下载不包含访问码、取消后重跑、启动失败后重试，以及无响应 Worker 的超时。它不测手机硬件性能。

原始结果见 [完整入口记录](evidence/p03/acceptance.json)、[P03 浏览器结果](evidence/p03/p03-browser.log)和 [构建结果](evidence/p03/build-p03.log)。历史远程 API 与 D1 原子能力证据仍见 [前次验收](P03_FINAL_VERDICT.md)。本轮没有修改服务器数据库提交实现。

## 真机测试由用户后续完成

iPhone 17 Pro Max 的原始五项报告和 151 ms 单次派生封装记录继续保留。它们不代表新 Worker 版本已完成真机测试。冷启动、重复样本、峰值内存、设备输入边界、最终 KDF 安全下限与可用性预算仍未测定，本轮按用户要求不继续执行。

完整独立安全评审仍属于 P07 的真实数据开放门槛。配置的独立模型不可用，本轮不宣称跨模型审查完成。测试环境继续只使用虚构数据。

Prove It Works 促成真实 Worker 与本地 D1 联合运行。Test Behavior, Not Implementation 促成以实际恢复结果、错误状态和下载内容为断言。Build the Lever 促成将新浏览器入口接入完整验证脚本。Type System Discipline 促成消息 schema 校验与派生类型。

远程复核可使用 `KEYORA_P03_BASE_URL=https://kryora.gooney.app pnpm exec playwright test --config playwright.p03.config.ts --grep 'runs crypto'`。配置只接受该独立测试域名。此入口使用同一专用访问码，保存实际线上八组结果和截图，不运行真实手机硬件基准。请不要把它指向正式用户环境。

本地 WebKit 的首次 HTTP 运行没有保留 Secure 会话 Cookie，原始失败见 [HTTP 记录](evidence/p03-worker/http-acceptance.json)与 [HTTP 浏览器日志](evidence/p03-worker/http-browser.log)。改为临时自签名 HTTPS 预览后，两个引擎十项通过，见 [HTTPS 日志](evidence/p03-worker/https-browser.log)。测试证书只在系统临时目录生成。测试允许该证书错误，线上 Cookie 与 TLS 策略没有放宽。超时用例等待 Worker 出现后再推进页面时钟，避免初始化先后顺序造成假失败。

## 当前部署与交付判定

独立测试站点 `https://kryora.gooney.app` 已更新至 Worker 版本 `407559d6-7dc5-4bbc-89d7-e57d655a0a2e`。部署源码摘要为 `5c731966f2d23ab2ea24af1a0a8136a518d5c2b15225a12d13dd90ecac1bb303`，与完整验证入口一致。原访问码与服务端签名密钥没有更换，原专用链接继续有效。

线上 Chromium 与 WebKit 各完成八组检查并下载报告，两项线上自动化用例通过。证据包括 [部署与健康状态](evidence/p03-worker/deployment.json)、[线上日志](evidence/p03-worker/remote-browser.log)、[Chromium 报告](evidence/p03-worker/remote-chromium.json)、[WebKit 报告](evidence/p03-worker/remote-webkit.json)、[Chromium 截图](evidence/p03-worker/remote-chromium.png)和 [WebKit 截图](evidence/p03-worker/remote-webkit.png)。健康检查经 curl 的正常 TLS 验证，确认专用测试模式与 D1 已连接。

按本轮范围，P03 功能补全与自动化验证通过。用户后续进行真机功能与性能验收。两次线上浏览器引擎测试不作为真实 iPhone 的新测试报告。PR 的新 CI 结果另行跟踪，不将本地通过冒充 CI 通过。
