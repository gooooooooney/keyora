# P05 认证密文 API 验证

本文保留首个 API 单元在 2026-11-09 的验证与审阅状态。后续完整 P05 的实现、验证及合并门槛见 [P05 验证记录](P05_VERIFICATION.md)。下文的“仍待完成”描述当时状态。

P04 的 [PR #5](https://github.com/gooooooooney/keyora/pull/5)已合并，基线为 `69ebecf3f2da55d47082f9e8a50c543c58290f3b`。用户授权继续使用 Codex 设计、实现与独立审阅。当前只完成 P05 的首个后端 API 单元，尚未完成整个 P05。

## 已实现的单元

正式账户会话现在约束建库、完整密文快照读取、条件对象提交和已提交请求查询。会话、邀请与权限校验由 P04 和 P05 共用，公开账户响应不变。管理员没有其他用户密码库的额外权限，P03 测试 Cookie 和 Bearer 不提供正式接口权限。

新增迁移只创建密钥封装表。建库在一个 D1 batch 中保存回执、当前代次、账户唯一库及两份封装。相同请求返回原结果，不同内容或跨操作复用 requestId 返回冲突。对象提交沿用 P03 原有实现。

完整快照在同一个读事务中读取封装和对象。缺失、损坏或身份版本不匹配的封装不会变成新用户状态。请求结果查询按账户和请求 ID 限定，保存的结果损坏或属于尚未支持的操作时安全失败。

协议形状、两份独立设计的选择与取舍见 [API 设计](P05_API_DESIGN.md)。

## 先失败，再通过

实施前针对正式密码库根接口执行验收。预期无账户会话返回 401，基线实际返回 404。原始记录见 [api-before.log](evidence/p05-api/api-before.log)。新增的同名验收现在通过。

这证明基线尚无该接口，不把产品尚未实现记为认证故障。测试使用真实 Hono 应用与 Workers 运行时。

## 运行验证

实现后本地执行结果如下，均使用虚构数据。

- `pnpm check` 通过，包含格式、类型与浏览器依赖边界。
- `pnpm test:integration` 的 55 项测试通过，其中新增密码库 API 24 项。
- `pnpm test:unit` 的 24 项测试通过，包括 HTTP 测试封装的 Node 解封装验证。
- `pnpm test:vectors` 的 4 项独立协议向量通过。
- `pnpm test:p03:acceptance` 的 13 项验收通过。
- `pnpm build:p04` 和 `pnpm build:production` 通过。
- `pnpm test:e2e:auth` 的 Chromium、WebKit 共 12 项账户页面回归通过，构建与浏览器测试串行执行。
- `pnpm test:boundaries` 通过，覆盖实际构建拒绝 Worker 和 demo 跨界导入。

日志位于 [evidence/p05-api](evidence/p05-api/)。页面回归仍替代账户 HTTP，仅证明页面合同。新增 API 集成测试使用真实 Better Auth 登录、密码校验和本地 D1，没有替代账户 HTTP 或存储。

## 新增 API 验收

新增集成测试从正式应用入口驱动以下行为。

1. 建库前返回空状态。建库后读回两个真实封装及空对象快照。
2. 并发相同建库返回同一结果，并发不同建库仅一次成功，未留下多余代次或回执。
3. 对回执、代次、密码库和封装的四个写入位置分别注入真实 SQL 失败，所有业务表无残留，原请求可重试成功。
4. 对象使用真实 AES-GCM 加密。读回密文能解密为原虚构内容，重试不增加版本，建库回执在之后的对象提交后保持不变。
5. 两个同版本对象提交仅一次成功。并发读取不出现对象数量与当前版本错配。
6. 普通成员与管理员的快照、密文写入和回执互相隔离。标识碰撞不会返回他人状态。
7. 缺失、撤销、停用邀请、缺失角色及 P03 测试会话均无法访问所有正式密码库操作。
8. 错误来源、跨站写入、畸形 JSON、错误方法、明文字段、封装身份或版本错误、非规范编码和超限正文被拒绝。
9. 已有库的封装缺失、损坏或版本错配时返回 503。损坏、未支持或请求身份错误的回执同样返回 503，不伪装成空库或未知请求。
10. 检查实际业务表、提交内容、响应和应用日志，确认无虚构主密码、恢复口令或记录密码标记。解密读回内容证明写入不是空操作。

测试不是远程 D1、真实设备、完整前端解锁或穷尽并发交错的证明。固定请求 ID 与库密钥只存在于公开的虚构测试 fixture，不用于产品建库。

## 客户端 KDF 与服务器测试的边界

首次集成尝试在 Workers 中调用客户端 Argon2id，因 workerd 禁止动态 `WebAssembly.compile` 失败。保留 [原始失败](evidence/p05-api/workerd-kdf-failure.log)。未放宽运行时限制或降低参数。

改为用 [fixture 生成器](../tests/integration/vault/generate-fixtures.mjs)在 Node 中生成真实的初始 keyRevision 1 封装。Node 单元测试验证同一封装的 master 和 recovery 能得到预期库密钥。Workers 检查存储读回的封装逐字段一致，并实际执行对象 AES-GCM 加解密。

```sh
node tests/integration/vault/generate-fixtures.mjs
pnpm test:unit
pnpm test:integration
```

生成器使用随机 salt 与 nonce，重跑会更新密文 fixture，随后需要格式检查与测试。这不是确定性密码学向量的替代；独立 libargon2/Python 向量仍由 `pnpm test:vectors` 验证。

## 审阅与交付状态

源码提交 `00eeefd2f68c410729afca4796d69d6f62b82be9` 的 [CI](https://github.com/gooooooooney/keyora/actions/runs/42585721274)已通过，未参与设计和实现的 Codex 执行者给出 [PASS+NOTES](https://github.com/gooooooooney/keyora/pull/6#issuecomment-6735631677)，没有阻塞发现。独立执行者复跑静态检查、55 项集成、24 项单元、4 项向量、13 项 P03 验收、12 项页面回归及构建边界，并比较基线与当前公开会话合同。详见 [完整审阅记录](evidence/p05-api/independent-verdict.md)和 [CI 原始状态](evidence/p05-api/ci-reviewed-head.json)。

[额外 HTTPS 探针](evidence/p05-api/independent-https.log)通过 Node HTTPS adapter 驱动实际应用与隔离本地 workerd D1，覆盖真实 Cookie 认证、根路径与子路径、正文限制、Fetch Metadata、密文持久化及解密、写入后建库回执不变、缺失回执、封装 vaultId 错配和回执身份错配。它是传输层补充证据，不冒充部署后的 Workers 或浏览器解锁流程。

独立审阅第一次单元测试在同时运行其他测试和构建的负载下超过 5 秒，见 [原始超时](evidence/p05-api/independent-unit-contention.log)。相同代码串行重跑 24 项通过，见 [串行结果](evidence/p05-api/independent-unit-serial.log)。原始 CI 也通过，因此未扩大超时、降低 KDF 成本或修改已验证实现。四次 Argon2id 解封装集中在一条测试中，仍是高竞争负载下的测试预算风险。若 CI 重现，再按独立封装场景拆分测试。

补充 HTTPS 脚本第一次因自定义 DNS 回调的地址格式失败，修正探针并使用新的隔离 D1 路径后通过。这是探针配置错误，未修改产品实现。审阅者核对过决策行与当前工作区会话记录，没有发现未证实的通过声明。

审阅后的补充仅归档文档和证据，不改变源码、测试、迁移或构建配置。最新 head 的 CI 状态以 [PR #6](https://github.com/gooooooooney/keyora/pull/6) 为准。PR 保持打开，不自动合并。独立注释检查已覆盖最终 15 个源码、迁移与测试文件，包括 fixture 生成器与 Node 测试。删除数为 0，没有 suppression、MUST KILL 或 REVIEW 保留项。这不代替正确性审阅。

本单元不改变页面交互，因此没有新的产品界面录屏。没有部署、执行远程迁移或访问实际管理员凭据。

## P05 仍待完成

客户端 Worker 中的建库与解锁、恢复密钥保存确认、锁定时清理和旧异步结果失效、记录编辑、文件夹批量修改、回收站、草稿与冲突界面、焦点刷新和多设备现场验收仍未接入。全库配额、回执保留与清理、远程压力和性能也未定稿。

P03 真机性能与最终 KDF 参数仍待用户后续验证。P04 的认证并发故障与区域性能仍未验证。P07 独立安全评审继续阻断真实密码数据开放。合并 P04、开始 P05 或通过本地 API 测试都不能替代这些门槛。

决策记录见 [decisions.tsv](evidence/p05-api/decisions.tsv)。Make Operations Idempotent 促成稳定回执与失败回滚。Test Behavior, Not Implementation 促成真实登录、数据库状态和解密结果断言。Build the Lever 促成可重跑的真实封装生成器。Prove It Works 促成实际运行与原始日志核对。
