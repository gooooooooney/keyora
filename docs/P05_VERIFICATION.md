# P05 完整密码库验收

本轮目标是完成 P05 剩余功能，再检查 [PR #6](https://github.com/gooooooooney/keyora/pull/6) 是否能够合并。用户已授权 Codex 分担设计、实现和独立审阅。本地功能、完整回归、性能、主线登录对照与录屏已完成。首轮完整独立审阅发现快照身份校验缺口；已修复该缺口，新独立复核为 PASS+NOTES，源码提交 ba07780 的完整 CI 已通过。用户交互审阅仍未完成。用户审阅实际交互后才能合并。

主线为已合并 P04 的 `69ebecf3f2da55d47082f9e8a50c543c58290f3b`。后端批量写和 GC 提交为 `6854928`，客户端提交为 `32f9e86`，验收脚本提交为 `1102904`。身份校验修复前的产品 `src` Git tree 为 `39500adb048f3292e1c6638255fe8a06c09de821`。此前 `00eeefd` 的独立 PASS+NOTES 仅覆盖首个 API 单元，不能覆盖本轮完整实现。历史记录保存在 [API 验收](P05_API_VERIFICATION.md)。

## 已实现的行为

浏览器 Worker 持有库密钥、已提交模型和保存结果未知时的原密文请求。建库先展示恢复密钥，要求保存确认和末尾字符核对，之后才提交。登录密码和主密码分开。完整快照必须全部通过 AES-GCM、身份、版本、文件夹引用与回收站时间验证才会展示。

界面接入记录、搜索、收藏、文件夹、回收站、条件保存、冲突处理和前台刷新。刷新保留编辑基线与草稿。未知保存结果保留同一 requestId 和密文，先核对回执或重试原请求。锁定、闲置、跨标签页、账户失效、退出与路由卸载统一清理内容并终止 Worker，迟到回复不能重新展示秘密。

文件夹删除与全部关联记录移到未分类使用同一原子批次。服务端按原架构接受 deletedAt/purgeAt 清理元数据，名称、凭据、备注、收藏及文件夹归属仍加密。scheduled handler 清理当前代次到期记录并原子递增库版本，恢复竞态安全跳过，重复执行无副作用。Cron 已写入配置，本轮没有执行部署。

正式写入限制为 5000 条记录、200 个文件夹、单个 ciphertext 128 KiB、当前代次 ciphertext 加 nonce 8 MiB、批量正文 16 MiB。这里按存储的 base64url ASCII 字符计算密文字节。JSON SQL 绑定按 UTF-8 分块，不超过 1,000,000 字节。旧单对象接口也受相同容量约束。详见 [完成设计](P05_COMPLETION_DESIGN.md)。

## 实际运行结果

完整回归串行执行，避免 KDF 与浏览器、构建互相争用 CPU。原始命令和结果见 [回归命令](evidence/p05-completion/regression/commands.json)。

| 验证 | 结果与证据 |
| --- | --- |
| `pnpm check` | 格式、类型和客户端依赖边界通过，[最终日志](evidence/p05-completion/regression/check-final.log)。 |
| `pnpm test:unit` | 原47项加新增5项，共52项通过，[修复后日志](evidence/p05-completion/identity-fix/unit.log)。 |
| `pnpm test:integration` | 70 项真实 Workers/D1 测试通过，[日志](evidence/p05-completion/regression/integration.log)。 |
| `pnpm test:vectors` | 4 项独立协议向量通过，[日志](evidence/p05-completion/regression/vectors.log)。 |
| `pnpm test:p03:acceptance` | 10 项 D1 和 3 项加密、备份验收通过，[日志](evidence/p05-completion/regression/p03-acceptance.log)。 |
| `pnpm test:boundaries` | 实际构建拒绝 Worker 与 demo 跨界导入，[日志](evidence/p05-completion/regression/boundaries.log)。 |
| production、P04、demo 构建 | 均通过，命令分别留在回归记录中。 |
| `pnpm test:e2e:auth` | Chromium、WebKit 共 12 项通过，[日志](evidence/p05-completion/regression/auth-browser.log)。该旧页面合同测试替代账户 HTTP。 |
| demo 与浏览器协议向量 | 桌面 Chromium 31 项、手机 Chromium 31 项、WebKit 30 项通过。WebKit 原有的剪贴板场景跳过 1 项。见三个 `regression/demo-*.log`。 |
| `pnpm test:e2e:sync --project chromium` | 10 项真实完整流程通过，[结果](evidence/p05-completion/results-functional-chromium.json)与[源码摘要](evidence/p05-completion/runtime-functional-chromium.json)。 |
| `pnpm test:e2e:sync --project webkit` | 10 项真实完整流程通过，[结果](evidence/p05-completion/results-functional-webkit.json)与[源码摘要](evidence/p05-completion/runtime-functional-webkit.json)。 |

P05 浏览器测试使用实际构建的 Cloudflare Worker、本地 HTTPS、真实 Better Auth Cookie、浏览器加密 Worker 与隔离本地 D1。只对实际响应延迟或丢弃来注入传输错误，不替代认证、加密或存储。测试模式使用独立临时 config、envDir 和数据库路径，不加载真实 `.env`、`.dev.vars` 或用户数据库。

两个完整功能运行的源码摘要均为 `0fba6d302ac1ef60fead39fdacf1c99665da8ae91f829627da449e46605d01fd`，各自运行前后不变。之后同步了旧账户测试的偏好存储断言、关闭专用性能运行中的视频编码，并新增单独的主线登录基线脚本；产品源码没有改变。功能命令每个浏览器有 2 项专用性能、录屏跳过，它们用单独命令执行。

## 十条现场场景

场景由完整浏览器流程与后端故障、竞态测试共同覆盖，不用页面截图代替数据库断言。

| Lane | 实际证明 |
| --- | --- |
| 1 | 共用登录、账户安全与权限合同回归通过，正式入口登录后需要单独建库或解锁。主线没有正式密码库 API，不能编造新增能力的前后速度比。 |
| 2 | 两个独立浏览器 context 分别真实登录与解锁，读取同一条已保存记录。 |
| 3 | 一方保存后另一方刷新仍保留原草稿与基线，显示冲突，显式选择后另点保存。旧版本并发与批次失败由真实 D1 断言补充。 |
| 4 | 先让实际 POST 提交，再丢弃响应。重试请求体逐字一致，requestId 不变，数据库只有一次写入。 |
| 5 | 断网及账户焦点核对失败保留草稿。锁定后清除内容与浏览器中未保存状态。 |
| 6 | 实际 Worker 已生成但被延迟的解密回复，在手动锁定后送达，界面仍保持锁定。 |
| 7 | 另一真实成员或管理员不能读、写、删或查询该库回执。数据库及响应均按可信会话账户隔离。 |
| 8 | 删除文件夹后账号移到未分类。1000 条批量转移逐条解密核对；过期批次、并发修改和每个 SQL 失败点都不留下部分写入。 |
| 9 | 回收站恢复、永久删除与到期清理正确。Cron 的重复执行、失败回滚和恢复竞态分别有真实 D1 测试。 |
| 10 | 刷新、路由、跨标签页、闲置和会话撤销遵守锁定。新增文件夹草稿也参与离页保护。 |

运行期间检查实际请求、业务表、日志和浏览器持久存储，未发现虚构秘密标记；正向解密确认存入的确实是对应内容。浏览器只允许持久化主题和闲置时长。关键截图位于 [审阅目录](evidence/p05-completion/review/)。

## 1000 条记录的本地性能

`pnpm test:e2e:sync:perf` 通过。实际 1000 条记录，每次保存都有 POST 200、一次版本增长及确认后的明文；另一 context 通过计时开始后发起的 GET 读取全部 1000 个对象并实际解密，再显示更新。保存与显式刷新交替采样各 5 次，失败数为 0。

| 路径 | 中位数 | 范围 | 本地预算 |
| --- | --- | --- | --- |
| 保存确认 | 437 ms | 414 至 991 ms | 不超过 2000 ms，通过。 |
| 第二 context 显式刷新 | 395 ms | 390 至 436 ms | 不超过 2000 ms，通过。 |

原始值、版本、数量、状态和逐请求耗时见 [samples.json](evidence/p05-completion/performance/samples.json)。测量包括加密、认证、HTTP、D1、完整解密与明文展示，排除准备数据、KDF 解锁、Node 解析及单独 profiling。DOM 按钮实际启用并激活，避免切换 OS 焦点触发额外自动刷新。专用性能运行关闭视频，其他浏览器验证仍录制。

另一次完整刷新 [trace](evidence/p05-completion/performance/refresh-profile.json) 中主渲染线程 RunTask 累计 174 ms，DedicatedWorker 为 55 ms。这是活动成本证据，不能单凭它确定唯一因果瓶颈。没有作出加速或回归百分比结论。测量机器为 2 核、本地 Chromium 与 HTTPS/workerd D1；它不代表远程 D1、物理 iPhone 或最终设备 KDF 预算。

## 主线共有能力的参考基线

`node scripts/p05-auth-baseline.mjs` 在已提交、源码干净的 `1102904ab4fd229d68bdc45e814bcc472c48b35f` 上通过。它直接从 Git tree 编译主线 `69ebecf` 与当前版本，使用同一个 Node HTTPS 适配器、隔离真实 workerd D1、同形状虚构成员、真实密码和 Cookie，交替记录各 5 次登录与会话读取。每次返回 200，实际 D1 会话数准确增加 1，失败为 0。见 [原始基线](evidence/p05-completion/auth-baseline/samples.json)和 [执行日志](evidence/p05-completion/logs/auth-baseline.log)。

登录中位数为主线289ms、当前305ms，范围分别271至355ms、278至335ms。会话读取中位数54ms、76ms，范围47至80ms、53至94ms。范围重叠，且独立 Node profile 不包含原生密码学线程和独立 D1 进程，不能确定因果瓶颈或声称性能改善。这是共用能力的本地传输参考，与上方实际 Worker/浏览器的密码库预算分开。

主线密码库接口在有、无真实会话时均为404；当前版本有会话返回200/null，无会话返回401。新增保存、解密与刷新没有对应主线能力，因此采用绝对预算，不编造速度比。

## 交互审阅材料

[实际录屏](evidence/p05-completion/review/flow.mp4)为 H.264、1280 × 800、43.08 秒。已抽帧检查保存成功、断网结果未知草稿、锁定后内容清除。桌面与手机的浅色、深色、详情及冲突截图均已生成并检查；用户交互审阅仍单独等待。录屏和性能运行的源码摘要均为 `104a8f49363eb24f37e50f314de239c68e75bcf130af01dc9c29e2780e3e0538`，运行前后不变。

## 保留的失败与修正

- [文件夹草稿原始失败](evidence/p05-completion/repros/folder-draft-before.log)直接跳到安全页面。修复统一派生账号与文件夹草稿的 dirty 状态，取消离开保留、确认离开清除并锁定。两个浏览器均通过。
- 原新增“保存时切换分类”测试等待一个正确禁用的控件，造成两端超时。测试现在断言忙碌期间无法切换、原草稿保留，真实确认后才切换，仍检查仅一次写入和版本增长。[原始失败](evidence/p05-completion/repros/initial-browser-failures.log)保留。
- 一次 WebKit 虚拟快进后解锁超过 20 秒，原因未证实；相同测试单独运行通过。新闲置探针只推进日期并等待真实定时器，保留实际解锁断言。[事件记录](evidence/p05-completion/repros/idle-scheduling.json)证明旧 Worker 关闭、新 Worker 创建和真实 200 请求。没有增加超时或修改产品锁定逻辑。
- 两次长任务被环境以 SIGTERM 中断，不能记为通过。保留原始输出，按浏览器拆分后分别取得完整退出结果，测试行为与预算不变。
- 旧账户页面断言要求存储完全为空，与 P05 允许的两个偏好项不符。[原始失败](evidence/p05-completion/repros/auth-preferences-before.log)保留。新断言只接受确切主题和闲置时长，仍拒绝额外内容。

## 新 head 的首次 CI 与测试连接调整

`1293528` 的 [CI](https://github.com/gooooooooney/keyora/actions/runs/43668643183/job/132673534597) 在 P05 浏览器步骤失败，所有前置步骤通过。P05 为19项通过、1项失败、4项专用性能和录屏跳过。失败发生在 WebKit 测试准备的管理员邀请 POST，错误为 `ECONNRESET`；测试主体尚未开始，与此前闲置解锁超时不同。见 [原始失败日志](evidence/p05-completion/ci-transport/initial-ci-failure.log)，虚构会话 Cookie 诊断行已脱敏。

管理员准备请求此前复用 Playwright 的 HTTPS 连接池。本次只增加 `Connection: close`，保留 Cookie、真实认证、一次邀请和201断言。没有修改产品代码、增加重试或扩大超时。服务端空闲关闭与旧连接复用是与时间线相符的假设，原 CI 缺少 socket 记录，确切原因仍未证实。

[可运行传输探针](evidence/p05-completion/ci-transport/transport-probe.mjs)故意在复用连接的第二次请求已产生副作用后断连。[原始事件](evidence/p05-completion/ci-transport/transport-probe.json)显示默认复用收到相同错误；独立新连接保留 Cookie 并完成一次写入；启用重试则产生两次副作用。这只验证连接故障类别与非幂等重试风险，不能冒充历史闲置竞态复现。源码路径与版本依据见 [分析报告](evidence/p05-completion/ci-transport/explanation.md)。

调整后 `pnpm check` 及两个浏览器各10项完整真实流程通过，见 [Chromium](evidence/p05-completion/ci-transport/results-chromium.json)、[WebKit](evidence/p05-completion/ci-transport/results-webkit.json)及同目录的运行摘要。两次运行均保持源码摘要不变，产品src树仍为 `39500adb048f3292e1c6638255fe8a06c09de821`。原始截图、性能和录屏保留在原目录，新验证证据单独归档。新提交仍需完整 CI 与独立审阅。

## 独立审阅发现与身份校验修复

未参与修改的 Codex 对完整 `42b9eb6` 给出 [FAIL](evidence/p05-completion/independent-review/first-verdict.md)。该提交的 [完整 CI](evidence/p05-completion/ci-transport/ci-reviewed-head.json)虽已通过，仍存在一个解析边界缺陷。对象携带自身的密码库 ID 和代次，AES-GCM 可以正确认证该对象，但当时的账户快照 schema 没有核对它们与外层快照是否相同。[真实加密探针](evidence/p05-completion/independent-review/identity-before.log)证实旧代次对象能在当前代次视图中展示。这不证明现有 SQL 查询会生成混合代次，也不把内部一致性校验冒充完整快照回滚防护。

修复只在 `accountVaultSchema` 的统一边界要求每个对象的 vaultId 和 generationId 均等于外层快照。保留内部对已解析类型的信任，不在 Worker 解密过程中重复加校验，不改变密文格式、KDF、数据库或 P03 诊断快照格式。

新增回归通过真实 AES-GCM 生成并正向解密有效密文，再将它放入身份不一致的快照，经实际 HTTP adapter 和 Worker runtime 处理。记录、文件夹各自跨密码库及跨代次共4例，在修复前均错误返回 open；正常快照对照通过，见 [先失败记录](evidence/p05-completion/identity-fix/before.log)。修复后4例均返回 integrity/locked 且不包含秘密，正常快照仍能打开，见 [5项通过记录](evidence/p05-completion/identity-fix/after.log)。新增用例在类型检查前使用权威 schema 解析带品牌标识，没有绕过类型系统。

修复后的静态检查、52项单元、70项集成以及 Chromium/WebKit 各10项真实流程通过，原始日志及每端运行前后不变的源码摘要位于 `evidence/p05-completion/identity-fix/`。首轮独立执行中的47单元、70集成、20真实浏览器及1000条性能通过仅覆盖修复前的源码，不能代替本次修复的独立复核。新的完整 CI 和独立复核均已通过，见下一节。

## 独立复核通过与技术就绪状态

未参与修复的新 Codex 对 `ba077801e49114e0ebf8d38af99f53cb913952c3` 给出 [PASS+NOTES](evidence/p05-completion/independent-recheck/verdict.md)，确认原阻塞已解决，没有新增已证实的阻塞。它属于同一 provider 的独立执行，不是异模型裁判或安全审计，也不是用户的界面批准或 GitHub 人工 APPROVED review。

复核重新生成真实 AES-GCM 反例，通过当前 HTTP adapter 与 runtime 验证17项检查，包括有效记录在前、错误对象在后的部分明文拒绝，根身份、封装、回收站、重复对象、内外版本、文件夹引用、未知字段，以及正常两对象和1000条完整明文对照。正常打开后再刷新混入错误代次，也清除并锁定。[原始17项结果](evidence/p05-completion/independent-recheck/identity-complete.log)及 [独立命令](evidence/p05-completion/independent-recheck/commands.jsonl)已归档。归档探针只将导入改为相对路径；根目录重新 bundle 执行也通过，结果另存 portable-probe.log，不覆盖独立结果。

独立静态检查、52项单元、70项集成、20项真实浏览器、4项向量、13项 P03 验收和实际构建边界均通过。三次功能和性能运行源码摘要均为 `599ee17affae83d241479fbbfb35d1c680da1a817675a78a38ae0433cbbba1fb`，运行前后不变。当前产品 src tree 为 `6d4868f2d7b7a3bd5a4e561a35dddfa573a3a365`。

复核的1000条实际保存确认中位数465ms，范围409至1024ms；第二 context 显式刷新中位数404ms，范围340至453ms。各五次交替样本均为200、1000个对象、版本2至6、失败0，均满足本地2秒中位数预算。原始样本和独立 trace 位于 `independent-recheck/fresh-evidence/performance/`；活动成本不代表独占墙钟或唯一瓶颈，不作加速或远程、真机结论。

源码 head 的 [完整 CI 元数据](evidence/p05-completion/identity-fix/ci-reviewed-head.json)为 SUCCESS，GitHub 在核对时为 CLEAN/MERGEABLE，没有新增未处理评论。[后续归档提交的 CI](https://github.com/gooooooooney/keyora/pull/6)单独跟踪。归档只修改文档和证据，不改变已审阅程序、测试、依赖或配置；不会把旧 head 的 CI 冒充新 head。

技术验收已完成。合并前仍需用户审阅已有截图和43秒录屏。P03 真机与最终 KDF 参数、远程 D1、回执保留政策及 P07 独立安全评审继续单列，真实数据开放不能由本次合并或 AI 复核替代。

## 审阅与剩余门槛

[注释检查](evidence/p05-completion/comment-review.md)覆盖 55 个文件，没有注释、抑制、MUST KILL 或 REVIEW 项。随后仅增加明确的测试断言、性能视频选项及基线脚本。[新增脚本注释检查](evidence/p05-completion/baseline-comment-review.md)同样为0。它不代替功能或安全审阅。[静态设计扫描](evidence/p05-completion/design-detector.log)只提示 Geist 字体过于常见；用户已固定该视觉风格，故保留。扫描不包含运行时对比度审计。

首轮完整独立 Codex 审阅为 FAIL；修复后的独立复核为 PASS+NOTES，源码提交 ba07780 的完整 CI 为 SUCCESS。用户还需审阅截图与 30 至 60 秒成功、失败流程录屏，然后决定合并。P03 真机和最终 KDF 参数、P04 区域与压力性能、回执保留清理政策、P07 独立安全评审和真实数据批准保持单列。本轮没有部署、远程迁移或访问实际账户。

[决策记录](evidence/p05-api/decisions.tsv)保留选择与反例。Model the Domain 促成任务级 Worker 与统一草稿状态。Make Operations Idempotent 促成稳定密文请求与回执。Prove It Works 促成真实 Cookie、D1、解密和界面断言。Explain the Number 促成工作量检查、原始样本与单独 trace，并限制性能结论。
