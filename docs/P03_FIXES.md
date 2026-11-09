# P03 五个验收缺陷的修复

目标是修复初次 P03 验收发现的五个缺陷，使已复现的错误行为消失，并将对应检查纳入 CI。五个缺陷的本地修复验证通过。P03 整体的远程 D1、浏览器 live、跨平台向量、物理设备性能和独立审查仍未完成。

## 数据结构和修复选择

对象命令保留现有 `expectedObjectRevision: number | null` 结构。null 表示创建，数字表示更新。`commitObjectMutation` 现在分别使用 INSERT 和条件 UPDATE，删除混合两种语义的 UPSERT。创建已存在的对象或更新不存在的对象均使整批回滚。

代次继续由 `(vault_id, generation_id)` 标识。分块回执改为 `(vault_id, generation_id, chunk_id)`，并用联合外键引用所属代次。正常重试和竞争失败后的回执查询均使用所属 vault。比较过强制 generation ID 全局唯一的方案，选择联合键以保留不同账户使用相同 ID 的既有协议。

恢复上传保留每块最多 100 条记录。每条记录绑定七个参数，每条 INSERT 最多容纳十四条记录。全部 INSERT 与暂存版本和回执共用同一个 batch。比较过缩小公开分块容量的方案，选择拆分 SQL 以保留已声明容量。补充用例在最后一组 INSERT 制造唯一键冲突，证明前面的组、版本和回执共同回滚，并能使用相同 chunk ID 重试。

创建暂存代次使用 `ON CONFLICT DO NOTHING`，同一账户重试返回首次保存的 expected revisions。batch guard 必须找到具有 restore 版本元数据的所属代次，因此不能把初始 current 代次误认为一次成功创建。并发创建收敛到同一行，重试不重置进度或刷新 captured revisions。

备份输入在 KDF 之前校验编码密文大小并解码 canonical base64url。密文上限对应 16 MiB 明文加 16 字节 GCM tag。解密后再次检查明文大小，再解析 JSON。

初始 P03 迁移从未部署到远程数据库，因此直接修正 `0001_p03.sql`。此变更不是对已经部署的旧 schema 的升级迁移，不得将它当作既有远程库的无损升级脚本。

## 实施和验证顺序

按 Bug fix playbook 执行。先复跑五个原始失败用例，再依次修复 A1、A2、A3、A4、A5，每项修复后运行对应原始用例。最后增加四个回归用例并运行完整验证入口。

吞吐检查采用一个执行者维护同一工作分支。D1 修复共享代次、回执和事务结构，因此顺序修改并逐项验证。备份修复独立于 D1，仍由同一执行者完成。配置中的 Grok 和 Claude provider 不可用，没有启动替代 provider，也没有声称完成独立架构探索或跨模型审查。

历史先提交带失败复现的 P03 本地实现，再提交修复，保留可比较的失败基线。初次基线提交为 `f48acca`。修复前日志保存在 [before-fix](evidence/p03/before-fix/d1.log)，当前成功日志在 [D1 验收日志](evidence/p03/acceptance-d1.log) 和 [加密与备份验收日志](evidence/p03/acceptance-backup.log)。

修复前输出摘录如下。

```text
      Tests  4 failed | 2 passed (6)
      Tests  1 failed | 2 passed (3)
```

修复后输出摘录如下。D1 多出的四项是补充回归用例。

```text
      Tests  10 passed (10)
      Tests  3 passed (3)
```

`node scripts/verify-p03.mjs` 返回 0。Biome、TypeScript、依赖边界、23 项原有单元测试、14 项原有集成测试、3 项固定向量、demo 构建及 13 项验收和补充回归测试均通过，共 53 项测试。命令退出码和被测源码摘要见 [机器记录](evidence/p03/acceptance.json)。记录中的 HEAD 是工作树修复提交前的基线，`sourceSha256` 标识实际被测的产品源码与迁移。

CI 增加 `pnpm test:vectors` 和 `pnpm test:p03:acceptance`。后续 PR 不能仅靠原有测试通过而跳过这些反例。

## 原则对应的具体决策

- Fix Root Causes 促成删除混合创建与更新语义的 UPSERT，并统一所有分块回执路径的账户范围。
- Model the Domain 与 Type System Discipline 促成保留合法输入类型，以 null 和数字区分对象创建与更新，并将回执归属写进联合主键及外键。
- Boundary Discipline 促成在备份导入边界执行 KDF 前检查输入大小，解密后才解析受限明文。
- Make Operations Idempotent 促成暂存创建在并发和响应丢失后的重试中返回首次捕获的版本。
- Sequence Work into Verifiable Units 促成先保存失败基线，再逐项修复和验证。
- Prove It Works 与 Test Behavior, Not Implementation 促成对实际返回结果、快照、回执及最后一组 SQL 失败后的状态作断言。
- Build the Lever 与 Encode Lessons in Structure 促成保留可重跑验证入口并将验收用例加入 CI。

## Attention

独立跨模型审查未执行，配置中的 Grok 和 Claude provider 不可用。当前模型完成实现和复核，不替代独立安全审查。

本轮没有连接远程 D1、部署 Worker 或使用真实密码。十三项本地验收通过不代表 P03 全部门槛通过。后续还需补齐 [P03 验收记录](P03_ACCEPTANCE.md) 中的未完成证据。

修复范围内未增加注释或 TypeScript suppressions。注释删除、恢复和约束编码数均为 0。没有需要保留的 REVIEW 注释。
