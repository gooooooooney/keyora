# Keyora 安全评审（P07）

状态：**自查完成，独立评审未开始**。独立安全评审是开放真实数据的硬门槛，不能由 AI 自验替代；没有评审预算时产品停在虚构数据验证阶段。本文档是评审的委托书与自查基线，评审人以此为范围清单逐项核查并直接补充发现。

## 1. 评审范围与边界

- 正式入口 `keyora-p04` Worker（wrangler.p04.deploy.jsonc），自定义域名 keyora.gooney.app，D1 `keyora-p04`，每小时定时清理任务。
- 不在范围：P02 demo 入口（独立构建与部署，虚构数据，仅历史演示）、P03 验收 Worker（kryora.gooney.app 保留）。
- 数据边界：服务端只保存密文与元数据（vault_objects 的 ciphertext、purge_at、revision）；明文只存在于用户浏览器内存与 Worker 加密上下文中。

## 2. 威胁模型（按信任边界）

| 边界 | 资产 | 威胁 | 现有缓解 | 待评审确认 |
|---|---|---|---|---|
| 用户浏览器 ↔ Worker | 登录会话、密文传输 | 窃听、重放、CSRF、跨站邀请 | HTTPS 强制、Cookie Secure/HttpOnly/SameSite=Strict、Origin 校验（跨站邀请 403，见 P04 部署验证第 3 项） | Cookie 属性与 CORS 矩阵复核 |
| Worker ↔ D1 | 密文、账户表 | SQL 注入、越权读写 | 参数化查询、guard 条件更新（transaction_marker 条件提交） | 全量 SQL 走查，确认无字符串拼接 |
| 加密协议 | 主密码、恢复密钥 | 弱 KDF、协议降级、密文篡改 | Argon2id（默认 64MiB/3 轮/4 并行）、AES-GCM 128 位标签、AAD 绑定协议头与 salt；密钥修订 keyRevision 并发拒绝（key-change.spec） | 独立参数审阅（P03 遗留）、向量复核 |
| 备份与还原 | 独立备份口令 | 错误口令、损坏文件、还原覆盖 | 独立口令派生（context "backup/file"）、导入校验失败即拒绝、还原前强制备份确认、暂存/冻结/条件切换（restore.spec） | 恢复演练复核（见 OPERATIONS.md） |
| 账户生命周期 | 已删除账户 | 历史恢复复活已删账户、会话残留 | 删除先撤销会话，幂等清理，退役数据不可重现（account-deletion.spec） | 从历史备份恢复的实机演练 |
| 依赖与构建 | 供应链 | 恶意依赖、构建注入 | pnpm 锁文件、构建产物不含 demo 入口（见 Lane 8 检查） | `pnpm audit` 结果评审、CI 加固 |
| 泄漏边界 | 日志、监控、密钥 | 秘密进入日志/报告 | 断言不落密码（assertNoPersistentSecrets、报告无密码约定） | wrangler tail 采样复核 |

## 3. 密码学清单

- 主密码 KDF、恢复密钥 KDF、备份口令 KDF：Argon2id，参数见 `src/core/crypto/protocol.ts` defaultKdfParameters。
- AEAD：AES-256-GCM，12 字节 nonce，128 位标签，AAD 绑定用途与版本（`src/core/crypto/aead.ts`）。
- 密钥封装：主信封 + 恢复信封双封装（vault_key_envelopes），密钥变更原子更新并递增 keyRevision。
- 随机源：`crypto.getRandomValues`（Worker/浏览器原生）。

## 4. 认证与会话

- better-auth 邮箱密码登录，邀请制（仅超级管理员可创建账户）。
- 会话表 auth_session，撤销路径：退出此设备、退出所有设备、改密全撤、账户删除全撤。
- 登录密码与主密码完全独立：改登录密码不解锁密码库；备份口令独立于两者。

## 5. 发现记录

| 编号 | 日期 | 来源 | 严重度 | 描述 | 状态 |
|---|---|---|---|---|---|
| — | — | — | — | 独立评审尚未开始，无外部发现 | — |

自查已修正的历史发现：P05 快照身份校验缺口（已修复并有先失败后通过回归，见 P05_VERIFICATION.md）。

## 6. 阻断项与开放门槛

1. 独立评审（人工或独立模型）完成并出具报告，阻断项清零。
2. D1 恢复、Worker 回滚、迁移兼容、会话重撤销、删除记录重应用演练通过（OPERATIONS.md）。
3. 真机 KDF 参数与远程 D1 压测（P03/P05 遗留）。
4. 用户明确批准后才能启用真实数据。

以上全部满足前，正式环境保持「技术验证阶段，请勿保存真实密码」横幅与虚构数据约定。
