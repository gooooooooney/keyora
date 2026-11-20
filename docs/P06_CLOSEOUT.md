# P06 收尾记录

2026-11-19。P06 功能已由 PR #7–#13 合并交付（后台同步修复、加密备份、还原、密钥与恢复密钥、表格 UI、CSV 导出、账户删除）。本记录补齐计划的验证证据、性能预算、审阅素材与 Lane 映射，作为 P06 收尾与 P07 启动依据。执行 head 为 `ada2d4e`（feat/vault-session-keepalive）。

## 单元验证

```sh
pnpm check                 # 通过（biome + tsc + 边界检查）
pnpm test:unit -- backup   # 10 文件 53 测试通过，含 1000 条基准
pnpm test:integration -- restore  # 7 文件 70 测试通过
```

计划的 `pnpm test:e2e -- recovery` 对应实际目录 `tests/e2e/sync`，经 `node scripts/verify-p05.mjs` 执行（该脚本自建本地 HTTPS + D1 环境并重放迁移）。本次执行：

- 全量 Chromium 19 通过 / WebKit 19 通过（2 skipped 为录制与性能专用用例）。
- P06 场景定向复跑：备份导出、还原（中断/冲突/提交失败）、CSV、账户删除×2 共 5 项通过；恢复密钥重设与旧 keyRevision 拒绝、导航/闲置/撤销回归共 2 项通过。

## Lane 映射（顺序自验）

计划指定 `grok-4.7-xhigh-fast` 十 Lane，该模型当前不可用。按计划预案顺序自验，独立模型审查保持未完成状态，不得由 AI 自验替代。每条 Lane 的可复现日志为对应 spec 在 head 的运行输出（verify-p05 本地环境），result.png 展示对应页面状态，来源逐条注明。

| Lane | 场景 | 覆盖 spec | result.png 来源 |
|---|---|---|---|
| 1 | trunk 回归 + head 备份/还原 | 全量 verify-p05 双浏览器通过 | 本次录制的备份导出成功页 |
| 2 | 忘记主密码用恢复密钥重设 | key-change.spec「recovers the vault…」 | P05 评审 recovery-confirmation.png（恢复密钥界面） |
| 3 | 登录口令不能解开密码库 | 认证与主密码全程独立；备份/还原均拒绝登录口令作主密码（backup.spec 断言） | P05 评审 locked.png（锁定入口无登录口令路径） |
| 4 | 并发拒绝旧 keyRevision | key-change.spec 同名用例含旧 keyRevision 拒绝 | 同 Lane 2 界面，断言以 spec 为准 |
| 5 | 备份含账号/文件夹/收藏/回收站且解密一致 | backup.spec 解码断言 | 本次备份导出成功页 |
| 6 | 错误口令/损坏文件/超限 KDF 拒绝 | restore.spec + backup.spec + format 单元测试 | 本次 restore-wrong-passphrase.png（无法校验备份） |
| 7 | 还原前要求确认，中断不改当前库 | restore.spec「restore keeps the current vault on interruption…」 | P05 评审 unknown-save.png（保存待确认界面） |
| 8 | 暂存期另一设备修改致冲突不静默替换 | restore.spec 冲突段（另一设备冻结期写入） | P05 评审 conflict.png |
| 9 | CSV 排除回收站且公式字段转义 | csv-export.spec | P05 评审 detail.png（表格导出入口） |
| 10 | 账户删除撤销会话、重复清理幂等 | account-deletion.spec 两用例 | P05 评审 empty.png（无库账户删除） |

## 性能预算

`tests/unit/backup/bench-1000.test.ts` 固定 1000 条虚构记录、5 次样本，原始值见 [backup-codec.json](../artifacts/P06/perf/backup-codec.json)：

- 导出中位 488ms、导入中位 456ms（含 Argon2id 64MiB 独立口令 KDF）。
- 剔除 KDF 的编解码中位：加密 2ms、解密 1ms。
- 预算「本地编解码中位 ≤ 2 秒」满足；提交分段耗时已在 restore.spec 与 P05 提交预算内覆盖；目标设备预算仍归 P03/P07 冻结项。

## 审阅素材

- [backup-export-success.png](../artifacts/P06/review/backup-export-success.png)：独立口令导出成功。
- [restore-wrong-passphrase.png](../artifacts/P06/review/restore-wrong-passphrase.png)：错误备份口令被拒且当前库未变。
- [flow.mp4](../artifacts/P06/review/flow.mp4)：42 秒录制，含成功与失败场景。

## 遗留与移交

- 交互审阅（计划 Review gate 第三项）等待用户查看上述素材后确认。
- 独立模型 Lane 审查与独立安全评审不可由 AI 自验替代，移入 P07 统一安排。
- 真机 KDF 参数、远程 D1 压测与真实数据开放仍为 P07 门槛。
