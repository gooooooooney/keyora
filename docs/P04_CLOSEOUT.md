# P04 CI 与验收收尾

用户要求先修复 CI、同步 P04 验收记录，经独立审阅合并后启动 P05。收尾基线为 `79507d8`，PR 为 [#5](https://github.com/gooooooooney/keyora/pull/5)。本轮不部署，不读取实际管理员密码，不修改远程数据。

## 超时定位

[失败 CI](https://github.com/gooooooooney/keyora/actions/runs/42570551720)中，首条认证测试超过默认 5 秒超时，其他 30 项集成测试通过。本地同版本完整检查和定向认证测试通过，不能据此把远程失败归为产品正确或直接重试。

临时诊断把首次请求拆为 routes 导入、service 导入和真实登录，原始输出见 [auth-diagnostic.log](evidence/p04-closeout/auth-diagnostic.log)。单次诊断显示时间主要花在认证服务的首次模块加载，加载后原登录断言正常通过。这是测试运行器诊断，不是线上冷启动基准，也不声称认证性能提高。

为独立验证该机制，在本地将目标测试预算收紧为 1 秒。原测试失败，移入初始化后通过，见 [修改前](evidence/p04-closeout/cold-import-before.log)与 [修改后](evidence/p04-closeout/cold-import-after.log)。这复现模块加载占用测试预算的机制，不冒充原 GitHub runner 上的 5 秒复现。

```sh
pnpm exec vitest run --config vitest.integration.config.ts tests/integration/auth --testNamePattern 'logs in without email services' --testTimeout 1000 --reporter verbose
```

修复仅在 `beforeAll` 增加认证服务加载。该 hook 已负责迁移和密码 fixture 初始化。服务仍运行真实 Better Auth，登录请求仍经过实际应用入口和本地 D1，原测试默认 5 秒预算及所有断言保持不变。没有修改认证算法、弱化密码成本、添加重试或跳过测试。

## 验收记录调整

[P04 验证记录](P04_VERIFICATION.md)改为当前状态，区分真实线上认证与替代 HTTP 的页面测试。[实施计划](IMPLEMENTATION_PLAN.md)同步 P03 功能补全、P04 已部署和本轮合并授权。架构中的 Better Auth 兼容性状态同步已有远程证据。

认证并发、远程故障注入和区域性能仍未验证。P03 真机性能与最终 KDF 参数冻结仍待完成。用户已授权继续虚构数据开发，不将这些保留项写成通过，P07 独立安全评审仍阻断真实数据开放。

## 验证与审阅

本轮修复后 `pnpm check`、31 项 Workers/D1 集成测试、P04 构建与 Chromium、WebKit 共 12 项页面测试通过。日志位于 [evidence/p04-closeout](evidence/p04-closeout/)。修复前同一基线的 23 项单元测试与 4 项协议向量亦通过，修复未改变产品代码。

独立注释检查未发现需删除的注释、suppression 或约束说明，删除数为 0。推送后的 CI 和独立运行审阅单独记录，本地结果不能代替它们。

Claude 与 Grok provider 被禁用，用户已允许未参与修改的 Codex 子代理独立运行和审阅 P04。独立执行者需比较主线与当前应用行为，并核对 CI 修复保留原断言。只有审阅通过且当前 head 的 CI 通过，才合并 PR #5。

## 执行安排

1. 先用 CI 日志和本地定向诊断定位超时。
2. 将依赖初始化移入 fixture hook，复跑原断言与完整集成测试。
3. 串行构建与执行 Chromium、WebKit 页面回归。
4. 独立审阅当前 PR，处理确认的问题，再合并并读取实际合并结果。
5. 从合并后的主线启动 P05，不发布新版本或开放真实密码数据。

本轮单行测试修复不改变函数边界，无需重做架构探索。一个执行者修改测试与文档，独立审阅使用隔离 checkout，避免共享构建目录。Origin CLI 不存在，使用 GitHub CLI 管理 PR。T3 原生 PR watch 负责 CI 等待，不运行额外轮询器。

Fix Root Causes 促成将运行器初始化与请求断言分开，而非增加超时。Sequence Work into Verifiable Units 促成先收尾并合并 P04，再开始 P05。Prove It Works 促成保留原断言、实际 D1 与浏览器验证。决策记录位于 [decisions.tsv](evidence/p04-closeout/decisions.tsv)。

## 已确认的交付结果

修复提交 `bab301a8ee2a2dfe534e20a7eece096571a02f1d` 的 [GitHub CI](https://github.com/gooooooooney/keyora/actions/runs/42571611806)通过。独立 Codex 执行者在隔离 checkout 对该精确提交给出 [PASS+NOTES](https://github.com/gooooooooney/keyora/pull/5#issuecomment-6733635672)，没有阻塞发现。

除重跑静态检查、31 项 Workers/D1 集成和 12 项页面测试外，独立执行者额外使用虚构账户，在真实本地 HTTPS 与 D1 上串行完成 Chromium、WebKit 的登录、邀请、改密、旧密码拒绝、设备撤销、权限限制和浏览器存储检查，没有替代 HTTP。还执行主线基线，确认此前正式认证接口返回 404。详见 [独立审阅记录](evidence/p04-closeout/independent-verdict.md)与 [真实浏览器输出](evidence/p04-closeout/independent-real-browser.log)。首次补充浏览器尝试因构建未带虚构 binding 返回 503，修正测试配置后完整重跑通过，未修改产品实现。

以该已验证 head 执行 squash merge。随后读取 [实际 PR 状态](evidence/p04-closeout/merged-pr.json)，确认 PR #5 于 `2026-11-09T06:18:25Z` 合入 `main`，合并提交为 `69ebecf3f2da55d47082f9e8a50c543c58290f3b`。P05 从该主线建立独立分支，不修改已合并 PR。

这是用户明确接受的同模型独立执行，不是跨模型审查或独立安全评审。并发故障、区域性能、真机 KDF 参数与 P07 门槛仍保持未完成。
