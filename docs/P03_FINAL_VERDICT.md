# P03 验收复核

2026-11-09 更新。用户将硬件性能测试移出本轮，由用户后续真机验证。Worker 与功能场景的最新补全记录见 [P03 功能补全](P03_FUNCTIONAL_COMPLETION.md)。下文保留前次验收的历史范围和结果。

目标是判断当前 P03 是否达到原计划的完整验收条件。结论为 **NOT VERIFIED**。核心加密协议、备份和数据库一致性在本轮测试中通过，但浏览器 KDF 的 Worker 隔离尚未实现，设备性能与参数预算尚未定稿。

本轮没有修改或重新部署产品运行代码。被测产品源码摘要仍为 `d833891248e36d5a19b639aad392ff6ac2ebba1439130fcde317f2773a6a2008`，与已部署测试环境记录一致。新增内容是验收探针、固定向量、回归测试、CI 测试同步修复和证据。

## 通过的验证

| 项目 | 实际结果 | 证据 |
| --- | --- | --- |
| 单元测试 | 23 项通过 | [unit.log](evidence/p03/unit.log) |
| 最新集成测试 | 21 项通过 | [integration-final.log](evidence/p03-final/integration-final.log) |
| 固定向量 | 4 项通过，新增完整协议向量及错误输入拒绝检查 | [vectors.log](evidence/p03-final/vectors.log) |
| 独立验收用例 | 13 项通过 | [D1](evidence/p03/acceptance-d1.log)、[crypto/backup](evidence/p03/acceptance-backup.log) |
| 浏览器全量回归 | 92 项通过、1 项 WebKit 剪贴板权限自动化按现有配置跳过 | [e2e.log](evidence/p03/e2e.log) |
| 独立完整向量的浏览器验证 | Chromium、手机 Chromium、WebKit 均通过 | [browser-vectors.log](evidence/p03-final/browser-vectors.log) |
| 真实远程 D1 API 验证 | 7 项通过 | [remote-api.json](evidence/p03-final/remote-api.json) |
| 真实远程一次性凭据 SQL 原子能力 | 3 项通过 | [remote-credentials.json](evidence/p03-final/remote-credentials.json) |
| 设备实测 | 用户提供的 iPhone 17 Pro Max Safari 报告中五项通过，单次派生与封装 151 ms | [原始报告](evidence/p03-remote/iphone-report.json)、[设备信息](evidence/p03-final/iphone-device.json) |

本地非浏览器测试共 61 项通过。全量验证入口通过后，补充了密钥版本变化与全部暂存批次边界测试，最新 21 项集成测试另存为 `integration-final.log`。全量入口执行了 Biome、TypeScript、依赖边界、实际构建的导入边界、production、P03、demo 构建及 E2E。完整命令和退出码见 [acceptance.json](evidence/p03-final/acceptance-before-worker.json)。补充测试之后重新运行 Biome、TypeScript 和依赖边界检查也通过，见 [check-final.log](evidence/p03-final/check-final.log)。

独立向量由系统 libargon2 和 Python cryptography 的 HKDF-SHA256、AESGCM 实现生成，再交给产品的 hash-wasm 和 Web Crypto 代码解密验证。固定输入覆盖 master、recovery、对象和备份，不用产品自己的加密结果作为期望值。Node 和浏览器同时检查错误恢复口令、密钥版本替换、对象 AAD 修改、密文位翻转、备份 nonce 修改的拒绝。此验证不是独立安全审查，也没有宣称已验证未来原生 iOS 客户端。

## D1 一致性证据

本地批次测试在创建与更新对象、创建恢复代次、100 条对象分组上传、冻结和恢复提交的每个 SQL 边界插入真实 CHECK 失败。每次失败后比较全部七张业务表的实际行，并保留正常提交的正向对照。另测仅改变 key revision 时，旧密钥版本的对象修改与冻结恢复均被拒绝且不改变状态。实现见 [failure-boundaries.test.ts](../tests/integration/d1/failure-boundaries.test.ts)。

远程 API 探针使用独立签名会话和真实 AES-GCM 虚构密文，验证以下行为。

- 缺失对象更新失败时，库版本和请求回执共同回滚。相同 request ID 随后可用于合法创建。
- 跨账户写入被拒绝，两个账户的快照不变。
- 相同请求重试返回原回执，修改内容后复用 request ID 被拒绝。
- 暂存未完成时旧快照仍可读取。
- 冻结之后的并发编辑使旧恢复提交失败。
- 在最后一组 INSERT 引发约束错误，失败后可以用相同 chunk ID 和原 staging revision 重试，全部旧分组和回执均未残留。
- 恢复成功后，使用最新 vault revision 修改退休代次仍被拒绝。

远程凭据探针直接使用仓库现有 SQL，验证两个消费者仅一次成功、八次并发失败最多计五次且随后无法消费，以及过期凭据拒绝。它证明 D1 的原子 SQL 能力，不表示 P04 正式认证已经实现。

远程测试只写入本轮新建的虚构账户、代次和凭据，不删除已有记录。没有改变用户手机会话。远程逐条批次位置故障没有全部注入，不能把本地全边界与远程后段失败的组合证据称为穷尽所有远程交错。

## 尚未满足的 P03 条件

### KDF 线程隔离未实现

[架构要求](ARCHITECTURE.md:139)明确规定主密码 KDF 在浏览器 Worker 中执行。当前 [p03-app.tsx](../src/web/app/p03-app.tsx:38)在页面线程直接调用 `runP03Checks`，后者直接调用 `wrapVaultKey` 和 `deriveWrappingKey`。没有浏览器 Worker 调度。

这是调用入口与目标架构的差距，不是本轮发现的密码算法输出错误。需将 KDF 计算放到浏览器 Worker，再验证结果回传、错误处理和界面响应性。不能仅凭 151 ms 的一次完成时间宣布线程隔离或完整解锁体验通过。

### 设备性能和参数预算未定稿

机型来自用户补充，记为 iPhone 17 Pro Max。原始 JSON 不修改，设备信息单独存储。151 ms 包含 Argon2id、HKDF 和封装，不包括完整首次加载、网络往返与解锁流程。

尚缺多次原始样本、冷启动与热状态、峰值内存、目标输入大小上限的设备结果，以及经审阅的安全下限和可用性预算。现有 64 MiB、三次迭代、四 lanes 仍为候选配置。上述性能条件来自 P03 计划，不因手机五项功能通过而自动完成。

### 现场证据与审查状态

现有截图和手机报告覆盖五项页面检查，其余场景主要由真实 API 和浏览器引擎探针证明。尚未按原计划保存全部十条 lane 的独立页面证据包。已有功能证据逐项列明，不把引擎或 API 检查伪装成新的手机页面操作。

完整独立安全评审属于 P07 和阶段 C 的真实数据开放门槛，原计划明确 P03 不设独立 review gate。此前验收文档将该事项与 P03 阻塞项混列，本轮更正为单独记录。它尚未执行，但不额外拿它阻塞 P03 功能判定。P03 自己要求的参数方案审阅和性能预算仍未完成。

## 本轮修复的验收问题

PR #4 的旧 CI 失败来自演示测试在确认框关闭前，查找全页同名“取消”按钮。已增加确认框不可见断言，保留草稿不丢失的检查。目标场景在三个浏览器配置各重复三次均通过，全量回归也通过。旧 CI 注解保存在 [ci-annotations.json](evidence/p03-final/ci-annotations.json)。本地成功不冒充推送后新 GitHub CI 的结果。

一次本地 E2E 被本轮并行构建干扰。失败请求在 `03:52:34.523Z` 收到预览页 HTTP 500，与 demo 构建写出产物的时段重叠。该次失败日志保留为 [e2e-concurrent-build.log](evidence/p03-final/e2e-concurrent-build.log)。此处记录为验收执行问题。随后通过单个串行入口完成所有构建，再运行预览与 E2E，全量通过。

## 可重跑入口

```sh
node scripts/verify-p03.mjs --complete
node scripts/verify-p03-remote.mjs
python3 scripts/verify-p03-credentials.py
```

远程命令需要当前账号的 Wrangler 登录和本地私有测试访问码，只允许配置中的独立测试库。不得在全量浏览器回归期间并行构建相同的 `dist`。`--complete` 已把构建与浏览器验收顺序写进脚本。

固定向量重新生成需要 Python、系统 `libargon2.so.1` 和 cryptography。本轮使用本机已有 cryptography 41.0.7，没有安装运行时依赖。执行 `python3 scripts/generate-p03-vectors.py` 后运行向量和浏览器检查即可重现。

本轮按 Prove It Works 核对真实数据库状态，按 Test Behavior, Not Implementation 保留正向对照和实际结果断言，按 Build the Lever 保存可重跑探针。按 Sequence Work into Verifiable Units 将构建与浏览器检查串行执行，避免共享产物污染结论。

## Attention

P03 核心协议和数据一致性在已执行场景中通过，整体验收仍未通过。优先补齐 KDF Worker 实现、设备性能与预算，以及剩余现场证据。独立模型 provider 仍不可用，不宣称做过独立模型审查。
