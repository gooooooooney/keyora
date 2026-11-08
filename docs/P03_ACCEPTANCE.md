# P03 验收未通过

本轮目标是判断 P03 是否满足加密、备份和 D1 提交不变量的验收条件。结论为 **NOT VERIFIED**。现有测试通过，但独立新增的行为验收用例复现了五个缺陷。P03 暂不能进入后续真实能力接入。

## 验收范围和方法

采用 figure-it-out 流程，按门槛映射、基线复跑、独立反例、证据归档、给出判定的顺序执行。严谨程度按安全敏感模块处理。只有实际执行的行为可以判为本地通过，缺失证据不能判为通过。

本轮只增加测试、验证脚本和验收记录，未修复被审查的产品代码。数据均为虚构，数据库为本地 Miniflare D1。分支是 `codex/p03-local`，P03 实现尚未提交。运行时的 HEAD、源码摘要、环境和命令退出码见 [机器记录](evidence/p03/acceptance.json)。源码摘要覆盖 `src` 和 `migrations`，用于区分未提交的实现与 HEAD。

执行前识别的阻塞项是物理 iPhone Safari 测量、隔离远程 D1 和独立评审。吞吐检查采用一个执行者顺序检查，避免多个审查者修改同一份未提交实现。原有测试与新增验收用例分开运行，避免用新预期掩盖原测试的覆盖缺口。配置中的 Grok、Claude provider 均被禁用，未替换为其他 provider。

可重跑入口是 `node scripts/verify-p03.mjs`。脚本运行原有检查和独立验收测试，将日志写入 `docs/evidence/p03/`。存在失败时退出码为 1，这是当前实现未通过验收的结果。新增测试通过独立配置运行，原有 CI 命令暂不包含这些用例。

## 已复现的缺陷

| 编号 | 等级 | 输入和实际结果 | 代码位置及建议 |
| --- | --- | --- | --- |
| A1 | P1 | 对不存在的对象提交 `expectedObjectRevision = 1`、新 revision 为 2，操作成功并返回 vault revision 1。应拒绝缺失对象的更新。 | `src/worker/db/mutations.ts:132`。对象不存在时 INSERT 无条件执行，版本条件仅作用于冲突更新。区分创建和更新的前置条件，并在同一 batch 内强制守卫。 |
| A2 | P1 | 两个账户各自创建相同 generation ID，并上传相同 chunk ID。第二个账户收到 `objectCount = 1` 的成功回执，但冻结后实际对象数为 0。 | `migrations/0001_p03.sql:20` 与 `:55`，`src/worker/db/restore.ts:161`。代次主键包含 vault ID，分块主键和回执查询却缺失 vault ID，导致第二个账户读到另一个账户的回执。统一归属范围，或强制全局唯一代次 ID。此复现证明错误成功回执，没有证明明文泄露。 |
| A3 | P1 | 上传 schema 允许的 100 条记录时，真实本地 D1 返回 `too many SQL variables`。 | `src/worker/db/restore.ts:181`。每条记录绑定七个参数，100 条生成 700 个参数。应在同一事务中拆成符合平台限制的语句，或调整并明确协议上限。 |
| A4 | P2 | 同一账户重复调用 `createRestoreGeneration`，第二次报 `UNIQUE constraint failed`。 | `src/worker/db/restore.ts:100`。创建暂存的响应丢失后无法按相同 generation ID 重试获取原结果。补幂等行为或明确可查询的恢复流程。 |
| A5 | P2 | 构造通过认证、满足 domain schema、文件小于 24 MiB，但明文大于 16 MiB 的备份。导入成功并返回 1700 条记录。 | `src/core/backup/format.ts:120`。明文大小只在导出路径检查，导入路径在解密后缺少对应上限。补解密前可推算的密文上限和解密后的明文检查。 |

A1 至 A4 的运行证据见 [D1 验收日志](evidence/p03/acceptance-d1.log)。A5 的运行证据见 [备份与加密验收日志](evidence/p03/acceptance-backup.log)。A3 同时符合 [Cloudflare D1 官方限制](https://developers.cloudflare.com/d1/platform/limits/)，每条查询最多绑定 100 个参数。

## 已执行的验证

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| Biome、TypeScript、依赖和 binding 边界 | 通过 | [check.log](evidence/p03/check.log) |
| 原有单元测试 | 23 项通过 | [unit.log](evidence/p03/unit.log) |
| 原有集成测试 | 14 项通过 | [integration.log](evidence/p03/integration.log) |
| 原有固定向量 | 3 项通过 | [vectors.log](evidence/p03/vectors.log) |
| demo 构建 | 通过 | [build.log](evidence/p03/build.log) |
| 新增 D1 行为验收 | 6 项中 2 项通过、4 项失败 | [acceptance-d1.log](evidence/p03/acceptance-d1.log) |
| 新增加密和备份行为验收 | 3 项中 2 项通过、1 项失败 | [acceptance-backup.log](evidence/p03/acceptance-backup.log) |

新增通过项包括按 null 前置版本创建对象、直接跨账户写入拒绝、正确恢复密钥解封装、错误恢复口令和 purpose 替换拒绝，以及对象身份各字段、nonce 和密文篡改拒绝。这些是模块级行为测试，不等同于浏览器端认证和恢复流程验收。

## P03 计划门槛

| 门槛 | 判定 |
| --- | --- |
| 源码、迁移、contracts、三份协议文档存在 | 本地已检查 |
| 对象版本和账户隔离不变量 | 未通过，A1、A2 |
| 恢复上传大小、重试和备份大小边界 | 未通过，A3、A4、A5 |
| 现有同旧版本并发、回执重试、批次失败回滚、旧代次拒写、一次性凭据原子操作 | 现有本地集成用例通过，未证明全部交错或批次每一步故障注入 |
| 跨平台完整协议向量 | 未完成。已有 Argon2id、AES-GCM、AAD 三个向量，没有完整派生、密钥封装和备份的跨平台固定输出证据 |
| 十条 live lane | 未执行。没有测试页或线上 API 接线，不把模块测试标为 live 通过 |
| 物理 iPhone Safari KDF 延迟、峰值内存、库加解密预算 | 未执行，参数尚未冻结 |
| 隔离远程 D1 事务和并发验证 | 未执行。本地已发现不变量失败，按计划停止远程接入 |
| 独立模型或安全审查 | 未执行，配置的 provider 不可用 |

下一步先修复五个已复现缺陷，让独立验收用例通过，再验证隔离远程 D1、浏览器 live lane 和物理设备性能。当前数据库资源不是唯一阻塞项。

## 原则如何影响本轮判定

- Prove It Works 要求运行被审查的真实模块，不能沿用上一轮的通过声明。
- Build the Lever 促成 `scripts/verify-p03.mjs`，把命令、源码摘要和日志保存为可重跑证据。
- Test Behavior, Not Implementation 促成针对冲突返回、实际对象数量和导入结果的断言，避免检查私有函数调用顺序。
- Model the Domain 促成基于账户、代次、分块和版本关系的验收矩阵。
- Type System Discipline 促成使用现有 schema 构造合法的 branded ID 和加密对象，不用类型断言绕过边界。
- Never Block on the Human 促成在不请求额外确认的情况下完成本地反例验证，缺少外部环境的项目明确保持未验证。

## Attention

独立审查未执行。Grok 和 Claude provider 均不可用，本轮是当前模型对先前实现的复核。

原有测试全绿不足以证明 P03 已验收。新增的九个行为用例有五个失败。此次没有修改产品实现，后续修复必须重新运行该入口，不能沿用本轮的成功日志。

注释检查在 P03 产品代码、新增验收测试和既有 D1、vectors 范围未发现注释或 TypeScript suppressions。删除数为 0，无恢复、REVIEW keep、约束编码或架构修改。
