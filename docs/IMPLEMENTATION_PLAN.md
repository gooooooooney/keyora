# Keyora Cloudflare 实施计划

按 React、Vite、Hono、Workers 和 D1 实现受邀个人密码库。
先让用户在虚构数据中完成全部操作，再证明真实认证、加密、同步和恢复，最后进入安全评审与受邀内测。
产品范围以 [PLAN.md](PLAN.md) 为准。设计依据见 [ARCHITECTURE.md](ARCHITECTURE.md)。
方案制定阶段只交付文档。用户已授权实施 P01、P02 和 P03，进度见 [P01 验收记录](P01_VERIFICATION.md)、[P02 验收记录](P02_VERIFICATION.md) 和 [P03 本地实现记录](P03_VERIFICATION.md)。P04 已开始本地实现，进展和未完成的远程门槛见 [P04 验证记录](P04_VERIFICATION.md)。P05 及后续仍为计划。
P01 对应 [PR #1](https://github.com/gooooooooney/keyora/pull/1)，P02 对应 [PR #2](https://github.com/gooooooooney/keyora/pull/2)。P03 有本地实现，但物理设备、隔离远程 D1、live、perf 和独立评审门槛尚未通过。

后续用户已授权独立远程 D1 与 `kryora.gooney.app` 测试部署，五项线上浏览器检查已通过。用户随后提交的 iPhone Safari 报告也记录五项通过和单次派生与封装 151 ms，证据见 [P03 手机测试环境](P03_DEPLOYMENT.md)。完整设备性能、剩余场景与独立审查门槛尚未通过，P03 整体验收仍未完成。

## How to read this

One box is one unit of work. Every box names the evidence. Check a box only when its evidence exists.

P01 与 P02 按 autopilot-stack 完成实现和交付。2026-11-07 用户已授权审查并合并这两个 PR。后续阶段仍需另行授权，没有执行远程部署。

Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

项目命令已由 P01 建立，当前入口见 `package.json`。各单元按实际证据勾选；计划校验通过不代表应用通过验收。

十条 live lane 是十个具体验证场景。技能默认验证模型为 `grok-4.7-xhigh-fast`，当前 provider 不可用，不宣称已完成多模型审查。不擅自切换 provider。实际执行可以由当前执行者顺序运行场景，独立模型审查状态另行记录。

性能门槛是待验证的产品预算，不是测量结果。记录设备、浏览器、网络、样本与原始数据。涉及真实加密的测试不得为了满足预算降低安全参数。每个头部先跑一次正确性检查，再按需运行性能探针。

## Program checklist

### Arm the program

- [ ] 向用户报告此方案和阶段边界。应用实施以用户后续明确指令开始。
- [ ] 在执行开始时读取 `git show origin/main:docs/PLAN.md`，以及已经合入的架构与实施文档，记录实际基线 SHA。
- [ ] 读取本地 `/root/.agents/skills/poteto-mode/SKILL.md`、`playbooks/autopilot-stack.md`、`/root/.agents/skills/how/SKILL.md` 和所用控制技能。不要假设仓库有 `pstack/` 目录。
- [ ] 仅在用户另外授权持续运行时设置 `/loop 1h` 或受支持的调度。当前不设置调度。
- [ ] 每次推进前核对实际产物、失败与等待条件。只在有新证据时发送 status message。状态消息不能替代验收记录。
- [ ] 阶段 B 前确认远程测试、服务资格与费用。阶段 C 前落实独立评审和运行预算。真实数据开放须通过 PRD 阶段 C。

### Spawn owners

- [ ] 按 P01、P02、P03、P04、P05、P06、P07 顺序执行，每个单元通过后再开始下一个。
- [ ] 默认一个执行者负责一个单元。按需委派前检查技能指定模型与 provider，不因不可用而静默换模型。
- [ ] 每个单元只修改其 Files 范围。公共协议变化同时修订架构、测试向量和消费者。
- [ ] P01、P02、P04、P05、P06 改变用户交互，提交 screenshot 和 video 供用户审阅后再合并。

### PR mechanics

- [ ] 执行阶段使用已连接的 GitHub 仓库。通过可用仓库工具或 `gh` 创建 PR，创建与推送后按环境要求绑定完整 PR URL。
- [ ] 提交前检查实际 diff，删除多余抽象、注释、敏感信息与 AI 套话。缺少 deslop 时手工执行该检查。
- [ ] 运行当前单元要求的 lint、类型、单元、集成、构建及浏览器验证。没有测试内容的检查不得假报成功。
- [ ] PR 描述写清用户行为变化、验证证据与剩余限制。每条外部审查意见按事实处理。
- [ ] 单元合入后刷新基线。发生实质变更时重新验证受影响场景，不保留旧 SHA 的成功结论。

### Verdict and merge

- [ ] 在实际 head SHA 上检查 unit、live 和 perf 证据，并明确哪些模型审查尚未执行。
- [ ] 交互变更把截图与录屏交给用户审阅。准备好 PR 不等于获得部署、付费或真实数据启用授权。
- [ ] 按 autopilot-stack 停在可审阅状态，由用户决定合并。PRD 的阶段 C 门槛单独满足，不能以代码合并替代。

### Boot recipe

- [ ] 执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`，等待本地页面与健康接口就绪。P01 建立并验证这些命令。
- [ ] 用 Workers Vite 插件运行本地 Worker 与 D1 binding。远程 D1 验证只使用隔离测试库和虚构记录。
- [ ] 使用 Playwright 驱动桌面和手机浏览器视口。真实 iPhone Safari 兼容性与 KDF 验证另外记录设备实测。
- [ ] 通过页面操作触发用户行为。API 并发和越权场景用集成探针辅助，页面截图不能作为数据库事务正确性的唯一证明。
- [ ] 每个场景保存截图、相关日志和断言结果到 `artifacts/Pxx/lane-n/`。产物不得包含真实秘密。检查 CI 上传规则，默认仅限虚构数据。

## 建立可运行工程与演示边界 (P01)

**Depends on.** None. 对应 PRD 阶段 A。

**Files.**

- [x] 创建或修改 `package.json、pnpm-lock.yaml、vite.config.ts、wrangler.jsonc、tsconfig 与 lint 配置`。证据为实际 diff。
- [x] 创建或修改 `src/web/app/**、src/worker/index.ts、src/adapters/demo/**、src/core/domain/**`。证据为实际 diff。
- [x] 创建或修改 `tests/unit/**、tests/integration/**、tests/e2e/**、.github/workflows/ci.yml`。证据为实际 diff。

**Build.**

- [x] 建立 React SPA、Hono 健康接口和 Workers Vite 开发入口。
- [x] 提供 check、test:unit、test:integration、test:e2e、build、dev 命令。各测试入口至少运行一个真实断言。
- [x] 定义账户状态和演示入口。显示演示标识，实现内存虚构数据、一键重置和刷新后锁定。
- [x] 为正式入口增加依赖边界检查。暂不实现正式认证与加密，不允许正式入口加载 demo 适配器。

**You see.**

- [x] 本地桌面和手机视口都能进入带演示标识的页面，API 404 返回 JSON，刷新后重新锁定。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [x] 执行 `pnpm check && pnpm test:unit && pnpm test:integration && pnpm build`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型当前不可用，场景已由当前执行者顺序自验；独立模型审查未完成。场景证据统一记录在 P01_VERIFICATION.md，不能用勾选代表独立审查。

- [x] Lane 1. Regression lane against trunk. 回归基线，记录 trunk 尚无应用，验证 head 能进入演示解锁页。Save `docs/P01_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 2. 桌面打开演示页，标识始终可见。Save `docs/evidence/p01/desktop.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 3. 手机视口打开演示页，没有水平溢出。Save `docs/evidence/p01/mobile.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 4. 从详情刷新回到锁定页。Save `docs/evidence/p01/flow.mp4`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 5. 一键重置恢复初始虚构记录。Save `docs/evidence/p01/flow.mp4`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 6. 直接访问未知 API 得到 JSON 404。Save `docs/evidence/p01/flow.mp4`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 7. 客户端构建无法导入 worker 模块。Save `docs/evidence/p01/build-boundaries.log`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 8. 访问 SPA 深层路由仍可加载页面。Save `docs/P01_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 9. 构建正式入口时不能启用 demo 适配器。Save `docs/evidence/p01/build-boundaries.log`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 10. 本地运行不连接远程数据库或真实邮件。Save `docs/P01_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [x] Metric. 页面从导航到演示解锁页可操作的耗时。
- [x] Probe. 固定桌面浏览器、冷启动资源、相同本地网络，五次样本取中位数。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [x] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [x] Rule. 提议预算为 head 不超过 2 秒；trunk 尚无应用时只比较共有健康探针，不计算应用加速比。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** The operator reviews before merge.

- [x] 将关键 screenshot 放入 `docs/evidence/p01/`，由 operator 在聊天中审阅。
- [x] 录制 30 至 60 秒 video 到 `docs/evidence/p01/flow.mp4`，展示成功和至少一个失败场景。
- [ ] 等待用户审阅交互变更后再合并。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## 完成全部虚构数据用户流程 (P02)

**Depends on.** P01. 对应 PRD 阶段 A。

**Files.**

- [x] 创建或修改 `src/web/features/**、src/web/session/**`。证据为实际 diff。
- [x] 创建或修改 `src/core/domain/**、src/adapters/demo/**`。证据为实际 diff。
- [x] 创建或修改 `tests/unit/domain/**、tests/e2e/demo/**`。证据为实际 diff。

**Build.**

- [x] 完成登录、建库、恢复密钥确认、列表、详情、编辑、文件夹、收藏和回收站。
- [x] 完成模拟忘记主密码、备份摘要与整体替换，以及账户设置的演示流程。
- [x] 加入验证码过期、限流、断网、复制失败、冲突、错误恢复密钥和损坏备份场景选择。
- [x] 实现闲置锁定、跨标签页锁定信号和异步结果失效。锁定时草稿也清理。
- [x] 密码生成使用安全随机源。手机逐层导航，桌面分类、列表、详情布局，支持键盘和主题。

**You see.**

- [x] 用户无需指导可完成 PRD 六条核心流程，失败时有明确提示，演示秘密在刷新和锁定后不残留。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [x] 执行 `pnpm check && pnpm test:unit && pnpm test:e2e --project=chromium && pnpm test:e2e --project=webkit`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型不可用，当前执行者已完成对应场景和三种浏览器配置的自验。证据统一记录在 P02_VERIFICATION.md。没有跨模型审查结论。

- [x] Lane 1. Regression lane against trunk. 回归基线演示解锁，再完成 head 新增、搜索和复制。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 2. 首次建库要求保存并确认恢复密钥。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 3. 新增同站点多个账号后按用户名查找。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 4. 断网保存保留草稿，重试后才显示已保存。Save `docs/evidence/p02/flow.mp4`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 5. 冲突显示当前版本和自己的修改。Save `docs/evidence/p02/conflict.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 6. 删除、恢复、永久删除及文件夹删除规则一致。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 7. 模拟忘记主密码后设置新主密码。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 8. 损坏备份不能替换当前演示记录。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 9. 锁定后搜索、详情、草稿和复制入口全部不可用。Save `docs/P02_VERIFICATION.md`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [x] Lane 10. 手机、暗色和键盘操作完成核心流程。Save `docs/evidence/p02/mobile-dark.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [x] Metric. 固定 1000 条虚构记录的搜索交互耗时。
- [x] Probe. 交替运行 trunk 共有搜索场景与 head，记录输入至列表更新的五次样本。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [x] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [x] Rule. 提议预算为 head 搜索中位数不超过 150 毫秒；trunk 无搜索时注明无可比基线。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** The operator reviews before merge.

- [x] 将关键 screenshot 放入 `docs/evidence/p02/`，由 operator 在聊天中审阅。
- [x] 录制 30 至 60 秒 video 到 `docs/evidence/p02/flow.mp4`，展示成功和至少一个失败场景。
- [ ] 等待用户审阅交互变更后再合并。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## 验证加密协议与 D1 提交不变量 (P03)

2026-11-09 范围调整。按用户要求，本轮完成 P03 功能与 Worker，硬件性能与真机验证留给用户后续执行。最新状态见 [P03 功能补全](P03_FUNCTIONAL_COMPLETION.md)，原性能清单保留待测。

**Depends on.** P02. 对应 PRD 阶段 B。

2026-11-08 初次验收发现的对象版本、账户间回执隔离、上传参数上限、暂存创建重试和备份大小检查缺陷已修复，十三项本地验收及补充回归用例通过。P03 整体验收仍未通过，最新复核补齐独立完整协议向量、远程 D1 探针和本地全部批次边界测试。2026-11-09 已补齐 Worker 与线上功能场景，设备性能预算按用户要求留待真机验证，详见 [P03 功能补全](P03_FUNCTIONAL_COMPLETION.md)。

**Files.**

- [x] 创建或修改 `src/core/crypto/**、src/core/backup/**、src/contracts/**`。证据为实际 diff。
- [x] 创建或修改 `src/worker/db/**、migrations/**、tests/integration/d1/**、tests/vectors/**`。证据为实际 diff。
- [x] 创建或修改 `docs/CRYPTO_PROTOCOL.md、docs/SYNC_PROTOCOL.md、docs/BACKUP_FORMAT.md`。证据为实际 diff。

**Build.**

- [ ] 先确认 B 阶段环境、费用与目标浏览器，继续只用虚构数据。
- [ ] 定稿编码、版本、KDF、nonce、附加认证数据和备份格式，建立跨平台测试向量。
- [x] 验证 D1 条件写、事务守卫、库版本、代次、requestId 和请求摘要共同提交。
- [x] 验证一致快照读取、暂存冻结、原子代次切换、失败不变与旧代次拒写。
- [ ] 记录 KDF 和输入大小上限的设备结果。验证一次性凭据消费与错误次数限制所需的 D1 原子能力。
- [x] 若任一不变量失败，停止真实能力接入，修正协议和提交设计后重跑。五个验收缺陷已修复并重跑本地验证。最新远程探针通过，设备性能和 KDF Worker 保持未完成。完整独立安全评审属于 P07。

**You see.**

- [x] 协议测试向量可重现。并发旧版本至多一个成功，失败批次不增加库版本也不留下成功凭据。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [x] 执行 `pnpm test:unit -- crypto backup && pnpm test:integration -- d1 && pnpm test:vectors`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。完整项目命令和限制见 [P03 本地实现记录](P03_VERIFICATION.md)。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型当前不可用，场景可顺序自验，独立模型审查不得标为完成。

- [ ] Lane 1. Regression lane against trunk. 基线记录模拟行为，head 在测试页验证真实加密解密的同一最终结果。Save `artifacts/P03/lane-1/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 2. 正确主密码解封装，错误主密码安全失败。Save `artifacts/P03/lane-2/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 3. 恢复密钥解封装且邮箱验证不能独立解密。Save `artifacts/P03/lane-3/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 4. 篡改密文或附加认证数据导致认证失败。Save `artifacts/P03/lane-4/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 5. 同旧版本两个并发请求至多一个提交。Save `artifacts/P03/lane-5/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 6. 相同 requestId 重试返回原结果，不同摘要被拒绝。Save `artifacts/P03/lane-6/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 7. 在批次各步骤注入失败，数据、版本和凭据共同回滚。Save `artifacts/P03/lane-7/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 8. 分块上传中断时旧代次仍可完整读取。Save `artifacts/P03/lane-8/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 9. 暂存完成后并发编辑使还原提交失败。Save `artifacts/P03/lane-9/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 10. 成功切换后旧代次修改失败，读快照保持内部一致。Save `artifacts/P03/lane-10/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. 目标设备的 KDF 解锁耗时、峰值内存与固定虚构库加解密耗时。
- [ ] Probe. 先测 trunk 共有界面开销，再在 head 单独测 KDF 与端到端解锁，交替记录设备数据。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [ ] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [ ] Rule. 提议预算为 不比较模拟与真实加密的速度比；在 P03 定稿经评审的安全下限与设备可用性预算，未定稿不能通过。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** None. P03 is not review-gated. 无计划内交互变更，协议和运维仍需审阅；若修复改变交互，拆出带截图和录屏的 PR。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## 接入白名单认证与可撤销会话 (P04)

**Depends on.** P03. 对应 PRD 阶段 B。

本地代码已实现，远程与完整验收尚未完成。详见 [P04 验证记录](P04_VERIFICATION.md)。

**Files.**

- [x] 创建或修改 `src/worker/auth/**、src/worker/db/**、migrations/**`。证据为实际 diff。
- [x] 创建或修改 `src/adapters/http/auth/**、src/web/features/auth/**`。证据为实际 diff。
- [x] 创建或修改 `tests/integration/auth/**、tests/e2e/auth/**、docs/AUTH_PROTOCOL.md`。证据为实际 diff。

**Build.**

- [ ] 核验并锁定 Better Auth 在 Workers 和 D1 的兼容版本，配置 Email OTP 与 CF 发信。
- [ ] 发送、注册、登录入口强制邀请资格。保护存储 OTP，限制重发与验证次数，并验证并发一次性消费。
- [ ] 实现 HttpOnly 会话、CSRF 与 Origin 检查，以及从主库验证撤销状态。
- [ ] 验证邮件投递与失败提示，禁止把凭据写入日志或 URL。
- [ ] 退出全部设备后下一个请求被拒绝。记录未来原生客户端会话接入约束。

**You see.**

- [ ] 受邀邮箱可登录并停在密码库锁定状态。非受邀邮箱和直接绕过页面的请求不能创建账户。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] 执行 `pnpm check && pnpm test:auth && pnpm build:p04 && pnpm test:e2e:auth`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型当前不可用，场景可顺序自验，独立模型审查不得标为完成。

- [ ] Lane 1. Regression lane against trunk. 对比 trunk 演示登录与 head 真实登录终态，明确二者能力不同。Save `artifacts/P04/lane-1/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 2. 受邀邮箱收到并使用验证码。Save `artifacts/P04/lane-2/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 3. 非受邀邮箱直接调用接口仍被拒绝。Save `artifacts/P04/lane-3/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 4. 错误、过期、已消费验证码均不能登录。Save `artifacts/P04/lane-4/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 5. 两个并发请求不能重复消费同一验证码。Save `artifacts/P04/lane-5/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 6. 超过失败次数后必须重新请求验证码。Save `artifacts/P04/lane-6/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 7. 跨站变更请求和无效 Turnstile token 被拒绝。Save `artifacts/P04/lane-7/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 8. 刷新保留账户会话但密码库保持锁定。Save `artifacts/P04/lane-8/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 9. 退出所有设备后第二个浏览器的下一请求失败。Save `artifacts/P04/lane-9/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 10. 邮件失败、429 和日志检查均无秘密泄漏。Save `artifacts/P04/lane-10/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. 排除邮件传输后的验证码验证 API 耗时。
- [ ] Probe. 相同测试区域交替运行共有健康接口，head 另外采集 OTP 验证请求，记录 Cloudflare trace 与样本。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [ ] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [ ] Rule. 提议预算为 验证 API 五次样本中位数不超过 1 秒；邮件投递单独记录，不用 Worker 耗时替代投递时间。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** The operator reviews before merge.

- [ ] 将关键 screenshot 放入 `artifacts/P04/review/`，由 operator 在聊天中审阅。
- [ ] 录制 30 至 60 秒 video 到 `artifacts/P04/review/flow.mp4`，展示成功和至少一个失败场景。
- [ ] 等待用户审阅交互变更后再合并。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## 接入真实密文密码库与多设备同步 (P05)

**Depends on.** P04. 对应 PRD 阶段 B。

**Files.**

- [ ] 创建或修改 `src/worker/vault/**、src/worker/db/**、migrations/**`。证据为实际 diff。
- [ ] 创建或修改 `src/adapters/http/**、src/core/sync/**、src/web/session/**、src/web/features/vault/**`。证据为实际 diff。
- [ ] 创建或修改 `tests/integration/vault/**、tests/e2e/sync/**`。证据为实际 diff。

**Build.**

- [ ] 实现客户端建库、解锁、记录与文件夹加密，以及当前代次的一致快照读取。
- [ ] 按 P03 协议实现记录条件写、幂等结果查询、回收站和文件夹批量修改。
- [ ] 接入前台更新检查和焦点刷新。保留正在编辑的内容，冲突必须由用户处理。
- [ ] 统一锁定清理与异步结果失效，明确保存超时的结果未知状态。
- [ ] 通过请求与数据库检查证明 API、持久化存储、日志中不存在明文秘密。

**You see.**

- [ ] 两个独立浏览器可访问同一虚构密码库。保存确认后另一设备读取更新，同条并发修改显示冲突。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] 执行 `pnpm check && pnpm test:unit -- sync session && pnpm test:integration -- vault && pnpm test:e2e -- sync`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型当前不可用，场景可顺序自验，独立模型审查不得标为完成。

- [ ] Lane 1. Regression lane against trunk. trunk 已验证认证可用，head 登录解锁并新增记录，两边共有登录行为不退化。Save `artifacts/P05/lane-1/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 2. 两个浏览器读取同一条已保存的虚构记录。Save `artifacts/P05/lane-2/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 3. 同时修改同一版本只能一次成功，另一次显示冲突。Save `artifacts/P05/lane-3/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 4. 响应丢失后使用同一 requestId 重试不重复新增。Save `artifacts/P05/lane-4/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 5. 断网保留草稿，锁定后草稿清理。Save `artifacts/P05/lane-5/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 6. 锁定前开始的迟到解密结果不能重新显示秘密。Save `artifacts/P05/lane-6/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 7. 跨账户读、写、删除和 requestId 查询全部失败。Save `artifacts/P05/lane-7/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 8. 删除文件夹后账号未分类，相关并发编辑使批量提交失败。Save `artifacts/P05/lane-8/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 9. 回收站恢复与重复到期清理结果正确。Save `artifacts/P05/lane-9/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 10. 刷新、多个标签页与会话撤销均遵守锁定规则。Save `artifacts/P05/lane-10/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. 固定 1000 条虚构记录的保存确认与跨设备刷新耗时。
- [ ] Probe. 同网络交替测共有登录与快照 API，head 测实际提交和第二设备显式刷新，不混用自动轮询等待。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [ ] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [ ] Rule. 提议预算为 保存确认及显式刷新各五次样本中位数不超过 2 秒；失败样本与重试单列。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** The operator reviews before merge.

- [ ] 将关键 screenshot 放入 `artifacts/P05/review/`，由 operator 在聊天中审阅。
- [ ] 录制 30 至 60 秒 video 到 `artifacts/P05/review/flow.mp4`，展示成功和至少一个失败场景。
- [ ] 等待用户审阅交互变更后再合并。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## 完成备份恢复与安全账户操作 (P06)

**Depends on.** P05. 对应 PRD 阶段 B。

**Files.**

- [ ] 创建或修改 `src/core/backup/**、src/worker/vault/restores/**、src/worker/jobs/**`。证据为实际 diff。
- [ ] 创建或修改 `src/web/features/backup/**、src/web/features/settings/**、src/worker/auth/**`。证据为实际 diff。
- [ ] 创建或修改 `tests/integration/restore/**、tests/e2e/recovery/**、docs/RECOVERY_RUNBOOK.md`。证据为实际 diff。

**Build.**

- [ ] 实现独立口令加密备份、摘要确认和跨账户导入时的重新加密。
- [ ] 实现还原前当前库备份、分块暂存、冻结、条件切换和过期清理。
- [ ] 实现忘记主密码、原子密钥封装更新、恢复密钥更新和近期账户认证。
- [ ] 实现客户端 CSV 导出与公式注入防护。再次验证主密码，提示明文文件风险。
- [ ] 实现账户删除状态、会话撤销与幂等清理，包含暂存和退役数据。备份最终清除时限由 P07 明确。

**You see.**

- [ ] 还原成功后内容与备份一致，任意失败不改变当前库。错误恢复密钥、旧恢复路径和错误备份口令不能恢复当前库。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] 执行 `pnpm check && pnpm test:unit -- backup && pnpm test:integration -- restore && pnpm test:e2e -- recovery`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型当前不可用，场景可顺序自验，独立模型审查不得标为完成。

- [ ] Lane 1. Regression lane against trunk. trunk 核心保存与复制继续可用，head 完成备份导出和还原。Save `artifacts/P06/lane-1/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 2. 忘记主密码时正确恢复密钥可设置新主密码。Save `artifacts/P06/lane-2/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 3. 仅邮箱验证码不能解开旧密码库。Save `artifacts/P06/lane-3/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 4. 主密码与恢复密钥更新并发时拒绝旧 keyRevision。Save `artifacts/P06/lane-4/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 5. 备份包含账号、文件夹、收藏和回收站且解密一致。Save `artifacts/P06/lane-5/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 6. 错误口令、损坏文件、超限 KDF 参数和无效关联均被拒绝。Save `artifacts/P06/lane-6/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 7. 还原前要求备份当前数据并确认，上传中断不改变当前库。Save `artifacts/P06/lane-7/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 8. 暂存期间另一设备修改导致提交冲突，未发生静默替换。Save `artifacts/P06/lane-8/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 9. CSV 排除回收站并安全处理公式开头的字段。Save `artifacts/P06/lane-9/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 10. 账户删除立即撤销会话，重复清理无副作用，退役数据不能重现。Save `artifacts/P06/lane-10/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. 固定 1000 条虚构记录的备份编解码与还原上传、提交分段耗时。
- [ ] Probe. 先记录 trunk 共有快照耗时，再单独记录 head KDF、编解码、上传和提交，各五次，端到端另记。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [ ] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [ ] Rule. 提议预算为 除独立 KDF 和网络传输外本地编解码中位数不超过 2 秒；提交中位数不超过 2 秒；目标设备预算在 P03 冻结。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** The operator reviews before merge.

- [ ] 将关键 screenshot 放入 `artifacts/P06/review/`，由 operator 在聊天中审阅。
- [ ] 录制 30 至 60 秒 video 到 `artifacts/P06/review/flow.mp4`，展示成功和至少一个失败场景。
- [ ] 等待用户审阅交互变更后再合并。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## 完成独立评审与受邀内测准备 (P07)

**Depends on.** P06. 对应 PRD 阶段 C，之后另行进入 D。

**Files.**

- [ ] 创建或修改 `docs/SECURITY_REVIEW.md、docs/OPERATIONS.md、docs/DELETION_POLICY.md`。证据为实际 diff。
- [ ] 创建或修改 `docs/BETA_CHECKLIST.md、docs/IOS_PROTOCOL_NOTES.md、部署和 CI 配置`。证据为实际 diff。
- [ ] 创建或修改 `必要的评审修复文件及对应回归测试，修复实质行为时拆出独立 PR`。证据为实际 diff。

**Build.**

- [ ] 安排独立安全评审，覆盖威胁模型、密码学、认证、依赖、发布和泄漏边界。没有评审预算时停在虚构数据验证。
- [ ] 完成 D1 恢复、Worker 回滚、数据库迁移兼容性、会话重新撤销与删除记录重应用演练。
- [ ] 确定备份保留和删除时限，必要时设置 R2 密文归档。证明不从历史恢复中复活已删除账户。
- [ ] 确定真实运行成本、配额、报警、数据大小边界、支持浏览器和故障响应责任。
- [ ] 交付 3 至 5 位受邀用户连续两周的内测记录模板，用户明确批准后才启用真实数据。
- [ ] 记录 iOS 加密测试向量、设备会话、Keychain 和自动填充接入要求，暂不开发 App。

**You see.**

- [ ] 有独立评审结果、阻断问题清零证据和可重跑恢复演练。正式开放仍需用户批准。 保存运行记录与实际 head SHA。

**Verify, unit.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] 执行 `pnpm check && pnpm test:unit && pnpm test:integration && pnpm test:e2e && pnpm build`，保存断言结果、失败与环境。按本单元建立对应命令和断言。P03 建立 `test:vectors` 命令。

**Verify, live.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked. Ten lanes on `grok-4.7-xhigh-fast` at the PR head. 该模型当前不可用，场景可顺序自验，独立模型审查不得标为完成。

- [ ] Lane 1. Regression lane against trunk. 在 trunk 与 head 重跑新增、同步、复制和恢复的核心回归。Save `artifacts/P07/lane-1/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 2. 读取独立安全评审报告并确认阻断项有修复证据。Save `artifacts/P07/lane-2/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 3. 在隔离环境恢复 D1 并核对虚构库内容。Save `artifacts/P07/lane-3/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 4. 恢复历史数据库后已删除账户不重新开放。Save `artifacts/P07/lane-4/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 5. 恢复后旧会话不能重新访问服务。Save `artifacts/P07/lane-5/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 6. 回滚 Worker 后 schema 兼容性通过既定窗口检查。Save `artifacts/P07/lane-6/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 7. 按文档触发故障告警，监控不采集秘密。Save `artifacts/P07/lane-7/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 8. 检查生产产物、域名和 binding 不包含 demo 入口或测试库。Save `artifacts/P07/lane-8/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 9. 确认账户删除文案与真实备份保留政策一致。Save `artifacts/P07/lane-9/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。
- [ ] Lane 10. 演练邀请开通、暂停服务和用户迁出，真实数据开关保持关闭直到批准。Save `artifacts/P07/lane-10/result.png`. Pass when 页面状态、必要 API 断言与上述预期一致，并附可复现日志。

**Verify, perf.** Tests alone are not sufficient verification. A PR is verified only when its unit, live, and perf boxes are all checked.

- [ ] Metric. 目标设备核心操作预算与隔离环境灾难恢复耗时。
- [ ] Probe. 复用 P01 至 P06 已冻结探针，交替验证 trunk 与 head，并计时完整隔离恢复演练。性能测量前读取 benchmark-checklist，保存原始数据与实际工作量。
- [ ] Baseline. 先记录实际 trunk SHA 与共有场景基线。trunk 没有新增能力时明确记录缺失，仅对新增工作设绝对预算，不编造比值。
- [ ] Rule. 提议预算为 核心操作满足既有预算；恢复时间和可接受数据损失目标由演练与预算定稿，未明确则不能开放真实内测。预算尚无实测值，超预算需解释原因并重新评估，不能填成已通过。

**Review gate.** None. P07 is not review-gated. 无计划内交互变更，协议和运维仍需审阅；若修复改变交互，拆出带截图和录屏的 PR。

**Merge.**

- [ ] 实际 head SHA 的单元、现场场景、性能证据与未完成事项均可审阅。
- [ ] 审查意见已处理，独立安全评审状态单列，不能由 AI 自验替代。
- [ ] 按 autopilot-stack 交回用户决定合并，不自动部署或启用真实数据。

## Close the program

- [ ] P01 和 P02 完成阶段 A 验收后，再决定是否投入阶段 B。
- [ ] P03 至 P06 全部通过虚构数据验证，协议、大小边界和兼容范围定稿。
- [ ] P07 完成独立安全评审、预算确认和运维演练，才能申请真实数据开放。
- [ ] 用户批准后进入阶段 D，记录 3 至 5 位用户连续两周的使用、跨设备、冲突与恢复情况。
- [ ] 阶段 E 单独计划 iOS，复用协议与测试向量，不把 App 计入 Web 完成条件。
- [ ] 交回真实 PR URL、head SHA、验证产物、用户审阅事项与剩余门槛。未执行的框不能勾选。

## Appendix A. Prototype evidence

本次仅使用一次性 SQL 探针检验基础条件写和代次切换，未实施应用。探针不在生产源码中。

- 基线分支为 `main`，SHA 为 `ccb3f7c129f90211143aef224aaf92aa2aa62329`。
- 探针文件为 `/tmp/keyora-architecture-probe/probe.py`。
- 原始输出为 `/tmp/keyora-architecture-probe/output.txt`。
- 非视觉探针，无截图。未创建额外分支或提交。

观察结果如下。

```text
conditional_record_write first=1 stale=0 payload=a
staged_restore visible_generation=1
stale_restore_commit changed=0 active_generation=1
restore_commit changed=1 stale_generation_write=0 visible_payload=restored
scope=single_connection_local_sqlite; excludes_D1_runtime_concurrency_crypto_and_idempotency
```

同一个 SQLite 连接中，过期条件更新零行，暂存不改变当前代次，版本变化阻止切换，切换后旧代次写入零行。

这些结果支持采用条件写和代次切换继续验证，不证明真实并发、D1 batch 事务守卫、幂等凭据、认证库兼容性、密码学或性能。相关未决问题由 P03、P04 的阻断性验收解决。临时目录可能被清理，长期证据在执行阶段由提交到仓库的探针和测试替代。

## Appendix B. Alternatives rejected

- 不采用 Next.js。现有需求的密码库内容在客户端解密和渲染，React SPA 足以承载首版流程。
- 不采用 PostgreSQL 和外部托管认证。用户已确定 CF 栈，D1 与 Workers 内的认证库先通过技术验证。
- 不采用整库单一密文作为日常同步单元。同一记录冲突是 PRD 的处理单位，记录级版本避免所有日常操作互相冲突。
- 不采用 KV 保存一次性验证码消费或撤销状态。最终一致性不满足即时安全判断。
- 不一次上传并覆盖整库。不可见代次暂存和条件切换支持中断重试，并保留失败时的现有数据。
- 不提前增加 Durable Objects、Queues、WebSocket 或跨平台框架。先验证当前设计是否已经满足需求。

## Appendix C. Risks

- P03 的本地 SQLite 探针覆盖有限。D1 条件提交与幂等事务未被证明，验证失败就停止同步接入。
- P03 的 Argon2id 参数与浏览器实现未冻结。真实 Safari 和目标设备验证通过后才确定预算。
- P04 的 Better Auth 在目标 Workers 与 D1 环境尚未实测。未通过前不自写认证替代品，不静默更换技术栈。
- P04 的 CF 发信存在账户、域名和套餐条件。技术验证失败时报告事实，由后续方案调整解决，不暗中接外部邮件商。
- P06 的服务端无法校验加密字段语义。业务完整性由客户端负责，服务端执行归属、摘要、配额与提交状态检查。
- P07 的独立安全评审、数据删除时限、备份与故障恢复目标尚无预算和实测结果，均阻断真实数据开放。
- 当前缺少项目控制技能，未来通过 Playwright 驱动 Web，通过 Workers 集成探针驱动 API。P01 建立可重跑命令，P03 以后补充隔离远程验证。
- 当前 Grok 与 Claude provider 不可用。多模型审查没有完成，不能把计划格式校验或当前执行者自验当作独立评审。
- 恢复服务端历史备份可能复活已删除数据与会话。P07 演练必须在重新开放前应用删除与撤销记录，未证明就不开放。

## Appendix D. Links and reading list

- [产品要求](PLAN.md)。每个单元开始前核对。
- [架构与官方依据](ARCHITECTURE.md)。P01 至 P07 共用。
- `/root/.agents/skills/how/SKILL.md` 用于架构和跨模块分析。
- `/root/.agents/skills/interrogate/SKILL.md` 用于协议争议的对抗检查，所需 provider 不可用时明确保留未完成状态。
- `/root/.agents/skills/playwright/SKILL.md` 用于浏览器操作验证。
- `/root/.agents/skills/benchmark-checklist/SKILL.md` 用于执行性能测量之前。
- `/root/.agents/skills/technical-writing/SKILL.md` 与 `/root/.agents/skills/unslop/SKILL.md` 用于文档。
- `/root/.agents/skills/show-me-your-work/SKILL.md` 用于执行期决策记录。本次本地记录放在 `/tmp/keyora-architecture-probe/decisions.tsv`。

依照 Foundational Thinking 先确定状态、协议和构建基础。依照 Sequence Work into Verifiable Units 逐个验收交付单元。依照 Make Operations Idempotent 设计写入、上传、提交和清理重试。Laziness Protocol 让单仓库、单 Worker 和 D1 成为初始部署边界。
