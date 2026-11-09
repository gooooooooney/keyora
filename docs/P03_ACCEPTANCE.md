# P03 验收记录

2026-11-09 更新。用户将硬件性能测试移出本轮，由用户后续真机验证。Worker 与功能场景的最新补全记录见 [P03 功能补全](P03_FUNCTIONAL_COMPLETION.md)。下文保留前次验收的历史范围和结果。

初次验收复现了五个缺陷。随后修复了这五个缺陷，原始九个行为用例和四个补充回归用例均已在本地通过。修复设计和证据见 [P03 缺陷修复记录](P03_FIXES.md)。2026-11-09 的功能补全与自动化验证通过，Worker、线上八组检查及故障处理已补齐。硬件性能与最终参数冻结按用户要求留待真机验证。最新结论见 [P03 功能补全](P03_FUNCTIONAL_COMPLETION.md)，[前次复核](P03_FINAL_VERDICT.md)保留历史缺口。

后续已按用户授权部署 [P03 手机测试环境](P03_DEPLOYMENT.md)，在真实 HTTPS 域名和远程 D1 上完成五项浏览器检查。用户随后提交的 [iPhone Safari 报告](evidence/p03-remote/iphone-report.json)也记录五项通过，单次密钥派生与封装耗时 151 ms。物理手机兼容性已有用户提供的执行结果，完整性能预算和剩余验收门槛仍待完成。

## 用户手机实测

用户提供的原始 JSON 已原样归档。报告时间为 `2026-11-08T03:20:30.938Z`，来源为 `https://kryora.gooney.app`，User-Agent 识别为 iPhone Safari。用户随后明确补充机型为 iPhone 17 Pro Max，单独记录在 [设备信息](evidence/p03-final/iphone-device.json)。不依据 User-Agent 推断准确系统版本。

五项结果均为 passed，覆盖加密解锁、加密备份恢复、远程密文写入读回与重试、同旧版本并发冲突，以及 100 条密文恢复切换。

`keyEnvelopeMs = 151` 是用户设备上的单次 Argon2id、HKDF 和密钥封装总耗时，不是纯 KDF 耗时。它支持该设备在本次操作中的功能兼容性结论。由于缺少多次样本、峰值内存和完整解锁路径预算，不据此冻结 KDF 参数或宣布性能验收通过。报告属于用户提交的客户端执行证据，不是独立安全审查或硬件证明。

## 验收范围和方法

采用 figure-it-out 流程，按门槛映射、基线复跑、独立反例、证据归档、给出判定的顺序执行。严谨程度按安全敏感模块处理。只有实际执行的行为可以判为本地通过，缺失证据不能判为通过。

初次验收只增加测试、验证脚本和验收记录，没有修改当时的产品代码。修复前记录见 [初次验收机器记录](evidence/p03/before-fix/acceptance.json)。数据均为虚构，数据库为本地 Miniflare D1。分支是 `codex/p03-local`。最新运行的 HEAD、源码摘要、环境和命令退出码见 [机器记录](evidence/p03/acceptance.json)。源码摘要覆盖 `src` 和 `migrations`，用于标识被测试的实现。

初次验收前缺少物理 iPhone Safari、隔离远程 D1 和独立评审证据。现已补充前两者的功能证据。完整独立安全评审属于 P07 的真实数据开放门槛，P03 原计划没有独立 review gate。P03 自身的参数审阅与性能预算仍待完成。吞吐检查采用一个执行者顺序检查，避免多个审查者修改同一份未提交实现。原有测试与新增验收用例分开运行，避免用新预期掩盖原测试的覆盖缺口。配置中的 Grok、Claude provider 均被禁用，未替换为其他 provider。

完整本地可重跑入口是 `node scripts/verify-p03.mjs --complete`。远程 API 和凭据 SQL 探针的命令见 [最终复核](P03_FINAL_VERDICT.md)。脚本运行原有检查和独立验收测试，将日志写入 `docs/evidence/p03/`。存在失败时退出码为 1。修复后 CI 通过 `pnpm test:p03:acceptance` 运行验收用例，同时执行固定向量检查。

## 初次验收复现的缺陷

| 编号 | 等级 | 输入和实际结果 | 代码位置及建议 |
| --- | --- | --- | --- |
| A1 | P1 | 对不存在的对象提交 `expectedObjectRevision = 1`、新 revision 为 2，操作成功并返回 vault revision 1。应拒绝缺失对象的更新。 | `src/worker/db/mutations.ts:132`。对象不存在时 INSERT 无条件执行，版本条件仅作用于冲突更新。区分创建和更新的前置条件，并在同一 batch 内强制守卫。 |
| A2 | P1 | 两个账户各自创建相同 generation ID，并上传相同 chunk ID。第二个账户收到 `objectCount = 1` 的成功回执，但冻结后实际对象数为 0。 | `migrations/0001_p03.sql:20` 与 `:55`，`src/worker/db/restore.ts:161`。代次主键包含 vault ID，分块主键和回执查询却缺失 vault ID，导致第二个账户读到另一个账户的回执。统一归属范围，或强制全局唯一代次 ID。此复现证明错误成功回执，没有证明明文泄露。 |
| A3 | P1 | 上传 schema 允许的 100 条记录时，真实本地 D1 返回 `too many SQL variables`。 | `src/worker/db/restore.ts:181`。每条记录绑定七个参数，100 条生成 700 个参数。应在同一事务中拆成符合平台限制的语句，或调整并明确协议上限。 |
| A4 | P2 | 同一账户重复调用 `createRestoreGeneration`，第二次报 `UNIQUE constraint failed`。 | `src/worker/db/restore.ts:100`。创建暂存的响应丢失后无法按相同 generation ID 重试获取原结果。补幂等行为或明确可查询的恢复流程。 |
| A5 | P2 | 构造通过认证、满足 domain schema、文件小于 24 MiB，但明文大于 16 MiB 的备份。导入成功并返回 1700 条记录。 | `src/core/backup/format.ts:120`。明文大小只在导出路径检查，导入路径在解密后缺少对应上限。补解密前可推算的密文上限和解密后的明文检查。 |

A1 至 A4 的修复前证据见 [D1 失败日志](evidence/p03/before-fix/d1.log)。A5 的修复前证据见 [备份失败日志](evidence/p03/before-fix/backup.log)。表中的代码位置对应修复前实现。A3 同时符合 [Cloudflare D1 官方限制](https://developers.cloudflare.com/d1/platform/limits/)，每条查询最多绑定 100 个参数。

## 已执行的验证

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| Biome、TypeScript、依赖和 binding 边界 | 通过 | [check.log](evidence/p03/check.log) |
| 原有单元测试 | 23 项通过 | [unit.log](evidence/p03/unit.log) |
| 最新集成测试 | 21 项通过 | [integration-final.log](evidence/p03-final/integration-final.log) |
| 固定向量 | 4 项通过，含独立实现生成的完整协议向量 | [vectors.log](evidence/p03-final/vectors.log) |
| demo 构建 | 通过 | [build.log](evidence/p03/build.log) |
| D1 行为验收和补充回归 | 10 项通过 | [acceptance-d1.log](evidence/p03/acceptance-d1.log) |
| 加密和备份行为验收 | 3 项通过 | [acceptance-backup.log](evidence/p03/acceptance-backup.log) |

新增通过项包括按 null 前置版本创建对象、直接跨账户写入拒绝、正确恢复密钥解封装、错误恢复口令和 purpose 替换拒绝，以及对象身份各字段、nonce 和密文篡改拒绝。这些是模块级行为测试，不等同于浏览器端认证和恢复流程验收。

## P03 计划门槛

| 门槛 | 判定 |
| --- | --- |
| 源码、迁移、contracts、三份协议文档存在 | 本地已检查 |
| 对象版本和账户隔离不变量 | A1、A2 已修复，对应本地行为用例通过 |
| 恢复上传大小、重试和备份大小边界 | A3、A4、A5 已修复，对应本地行为用例通过 |
| 同旧版本并发、回执重试、批次失败回滚、旧代次拒写、一次性凭据原子操作 | 本地全部批次 SQL 边界注入失败后，七张表状态不变；远程 API 七项和凭据 SQL 三项通过，不宣称穷尽远程交错 |
| 跨平台完整协议向量 | 独立 libargon2 和 Python cryptography 生成完整向量，Node、Chromium、手机 Chromium、WebKit 验证通过。未验证未来原生 iOS 客户端 |
| 十条 live lane | WebKit 手机仿真及用户提交的 iPhone Safari 报告均记录五项线上检查通过；尚未覆盖全部十条 live lane |
| 浏览器 KDF Worker 隔离 | 已完成。后台运行整套检查，支持取消、超时、异常退出与消息校验，Chromium 与 WebKit 验证通过 |
| 物理 iPhone Safari KDF 延迟、峰值内存、库加解密预算 | 用户确认 iPhone 17 Pro Max，单次派生与封装 151 ms，五项功能通过；多次样本、峰值内存和完整预算缺失，参数尚未冻结 |
| 隔离远程 D1 事务和并发验证 | 已验证写入、重试、冲突、分块恢复、跨账户拒绝、失败回执回滚、后段 INSERT 失败后同请求重试、暂存读取与旧代次拒写。范围和原始结果见最终复核 |
| 独立模型或安全审查状态 | 未执行，配置的 provider 不可用。完整独立安全评审另列为 P07 门槛，不额外作为 P03 review gate |

本轮已完成 Worker 与线上功能检查。设备性能原始样本、预算和最终参数由用户后续真机验证，详见功能补全记录。

## 原则如何影响本轮判定

- Prove It Works 要求运行被审查的真实模块，不能沿用上一轮的通过声明。
- Build the Lever 促成 `scripts/verify-p03.mjs`，把命令、源码摘要和日志保存为可重跑证据。
- Test Behavior, Not Implementation 促成针对冲突返回、实际对象数量和导入结果的断言，避免检查私有函数调用顺序。
- Model the Domain 促成基于账户、代次、分块和版本关系的验收矩阵。
- Type System Discipline 促成使用现有 schema 构造合法的 branded ID 和加密对象，不用类型断言绕过边界。
- Never Block on the Human 促成在不请求额外确认的情况下完成本地反例验证，缺少外部环境的项目明确保持未验证。

## Attention

独立审查未执行。Grok 和 Claude provider 均不可用，本轮是当前模型对先前实现的复核。

原有测试全绿不足以证明 P03 已验收。初次九个行为用例中五个失败，修复后连同四个新增回归用例共十三项通过。最新远程和设备证据见最终复核，不能把单次设备耗时作为完整性能验收。独立安全审查状态仍单列。

注释检查在 P03 产品代码、新增验收测试和既有 D1、vectors 范围未发现注释或 TypeScript suppressions。删除数为 0，无恢复、REVIEW keep、约束编码或架构修改。
