# Keyora 运维手册（P07）

正式环境为 Worker `keyora-p04`（域名 keyora.gooney.app，D1 `keyora-p04`，每小时定时任务）。演示与验收入口独立部署，与本环境无关。

## 1. 常规发布

```sh
pnpm check
pnpm exec wrangler d1 migrations apply KEYORA_DB --remote --config wrangler.p04.deploy.jsonc
pnpm deploy:p04
```

- 迁移必须先于部署应用；迁移文件只允许增量（CREATE TABLE / CREATE INDEX），禁止 DROP、ALTER、DELETE 既有列。当前 0001–0006 全部满足。
- 发布后冒烟：`/api/health` 返回 `{"status":"ok","service":"keyora"}`；首页引用的新资产哈希变化；关键功能截图。
- 发布记录按惯例写入 docs/P0*_*.md，含 Worker 版本 ID。

## 2. 回滚

- Worker 回滚：`pnpm exec wrangler rollback`（或 deployments 列表指定版本）。客户端资产随 Worker 版本回滚。
- 数据库不回滚：只前滚。回滚窗口兼容性由「增量迁移 + 旧代码兼容读」保证——新代码允许写入旧代码可忽略的列/表，旧代码面对新 schema 只读自己认识的表。迁移评审时按此规则把关。
- 回滚后必须冒烟登录、建库、解锁、同步四项核心操作。

## 3. D1 备份与恢复

- 例行备份：`pnpm exec wrangler d1 export KEYORA_DB --remote --output backup.sql --config wrangler.p04.deploy.jsonc`，建议每周一次，保存于服务器 /root/.config/keyora/backups/（已有 pre-p05 副本）。
- Cloudflare D1 自带 Time Travel（30 天内任意时间点恢复），灾难恢复优先用 Time Travel，其次用 SQL 导出。
- 隔离恢复演练：本地起独立 D1（临时 config），导入备份 SQL，应用迁移至最新，对比关键表行数与抽样内容；演练步骤与结果记入 artifacts/P07/。
- 恢复后不变量：已删除账户不得复活。恢复时点必须选择在删除完成之后（Time Travel 支持选点）；SQL 导出备份可能早于删除事件，恢复后必须核对 account_deletions 清单并让清理任务重放。演练必须覆盖「恢复历史库 + 等待/触发定时任务」后删除账户仍不可登录。

## 4. 定时任务与监控

- `schedule: 0 * * * *` 每小时执行回收站过期清理与账户删除清理（purge.ts 条件更新，幂等）。
- 观测：`pnpm exec wrangler tail keyora-p04`；错误排查看 Worker 异常与 D1 用量面板。
- 报警：当前无自动告警通道（未接邮件服务）。过渡约定：每周人工检查 tail 与 D1 面板；接通报警前不开真实数据。
- 监控不得采集秘密：tail 输出如含密文或凭据立即脱敏；报告与日志遵循仓库「不落密码」约定。

## 5. 密钥与配置

- AUTH_SECRET：Workers Secret，独立随机密钥，私密运维副本 /root/.config/keyora/p04-auth-secret。轮换会使全部会话失效，按停机窗口操作。
- 超级管理员：gooney.me@gmail.com；密码仅用户掌握，重复引导脚本不重置已有管理员。
- 配置真源 wrangler.p04.deploy.jsonc；本地开发用 wrangler.p04.jsonc（无远程 D1、无邮件 binding）。

## 6. 成本、配额与边界

- Workers 免费额度、D1 免费额度（读 5 百万行/日、写 10 万行/日量级）足够内测；真实用量发布前以面板实测为准，本文档不编造数字。
- 数据边界：单库软上限 5000 条记录、备份 ≤ 24MiB、明文 ≤ 16MiB（代码强制）；超出即拒绝并提示导出/清理。
- 支持浏览器：桌面 Chromium 与 WebKit 已通过自动化（verify-p05 双引擎）；Firefox 未入自动化，内测声明「Chrome/Edge/Safari 最新版」。
- 故障响应：数据疑似丢失→先用 Time Travel 冻结时间点再排查；会话异常→revoke-sessions 全撤；响应责任：用户本人（单一运维），外部支持暂不承诺。

## 7. 已执行演练记录

| 演练 | 日期 | 结果 | 证据 |
|---|---|---|---|
| D1 隔离恢复 + 内容核对 | 2026-11-19 | 通过 | artifacts/P07/drill-d1-restore/ |
| 删除记录重应用（恢复后不可复活） | 2026-11-19 | 通过 | artifacts/P07/lane-4/ |
| 会话重新撤销 | 2026-11-19 | 通过 | artifacts/P07/lane-5/ |
| 回滚窗口兼容检查（增量迁移核查 + 全量集成） | 2026-11-19 | 通过 | artifacts/P07/lane-6/ |
| 生产产物无 demo 入口/测试库 | 2026-11-19 | 通过 | artifacts/P07/lane-8/ |

演练方法说明：隔离恢复使用独立持久化目录（wrangler d1 --local --persist-to），对 SQLite 执行 WAL checkpoint 后整库复制到全新实例，核对表计数与密文抽样一致（drill-d1-restore/compare.json）。`wrangler d1 export` 不支持 --persist-to，本地库备份用 checkpoint + 文件复制或对远程库使用 export。
