# P05 首个认证密文 API 单元

## 目标与基线

P04 已经独立执行审阅并合并，基线为 `69ebecf3f2da55d47082f9e8a50c543c58290f3b`。本单元将已验证的 P03 密文仓储接到真实账户会话，完成建库、读取、条件写和已提交请求查询。客户端加密 Worker、建库确认、解锁、编辑和多设备界面属于随后单元，本单元不代表整个 P05 完成。

用户已允许 P05 使用 Codex 进行设计、实现和独立审阅。两个 Codex 设计草案均读取实际代码并比较不同结构。配置中的 Claude/Grok provider 不可用，arena 要求的异模型交叉裁判无法执行，由当前执行者逐项选择并记录，不称为跨模型评审。

## 现有调用链

正式 Worker 只挂载账户接口。Better Auth 从未缓存的 Cookie 会话取得身份，随后检查有效邀请和角色。公开账户响应没有内部账户 ID。

P03 的 `commitObjectMutation` 用可信账户 ID 限制库归属，并在一个受守卫约束的 D1 batch 中提交回执、库版本和对象。`readVaultSnapshot` 用单个 SQL 读取当前代次和对象。P03 的诊断 Cookie 与测试 Bearer 不用于正式账户接口。

## 调用方式

```text
GET /api/v1/vault
  => null，账户尚无库
  => {vaultId,generationId,vaultRevision,keyRevision,masterEnvelope,recoveryEnvelope,objects}

POST /api/v1/vault
  {requestId,vaultId,generationId,masterEnvelope,recoveryEnvelope}
  => {kind:"vault-created",requestId,vaultId,generationId,vaultRevision:0,keyRevision:1}

POST /api/v1/vault/mutations
  现有 ObjectMutation => 现有 MutationResult

GET /api/v1/vault/requests/:requestId
  => 已保存的建库结果或对象提交结果
  => 404，该账户尚无这个已提交回执
```

所有操作都从服务器会话取得账户，不接受客户端指定归属。未找到回执不代表仍在处理的请求最终不会提交。调用方应以同一个 requestId 和完全相同内容重试，不能另生成请求 ID。

## 数据与模块

数据形状先于实现。建库命令、建库结果、完整快照和回执联合从 strict Zod schema 派生。快照只能完整返回或 null，不提供缺少封装的半初始化状态。

- `src/contracts/vault.ts` 持有共用快照与新建库、回执 schema。将 P03 的快照 schema 移到这里并同时迁移消费者，删除旧名，保持 P03 JSON 格式。
- `src/worker/auth/session.ts` 统一未缓存会话、有效邀请、角色和品牌账户 ID。P04 与 P05 同时使用它，P04 公开行为不变。
- `src/worker/vault/routes.ts` 处理方法、同源、体积、JSON、身份和 HTTP 错误映射，直接复用对象提交仓储。
- `src/worker/db/account-vault.ts` 负责原子建库、稳定建库回执和账户内请求结果查询。
- `src/worker/db/snapshot.ts` 保留原快照能力，并增加完整账户库读取。私有 SQL 构造和解析复用，两个查询放在同一个 D1 batch 中，封装与对象来自同一读事务。
- `migrations/0004_p05_vault.sql` 只增加封装表，不回填诊断库，不改变 P03 表。

建议的核心签名如下，不提交未实现的运行 stub。

```ts
readAccountIdentity({auth, db, headers}): Promise<AccountIdentity | null>
createAccountVault(db, accountId, command): Promise<VaultCreated>
readAccountVault(db, accountId): Promise<AccountVault | null>
readCommittedRequest(db, accountId, requestId): Promise<CommittedRequest | null>
```

账户 ID 只由会话边界解析。内部传递可信类型。数据库 JSON 属于另一个输入边界，仍需解析。

## 原子建库与幂等

新增 `vault_key_envelopes`，以 vault_id 为主键并外键引用 vaults。两列保存经过校验的 master 与 recovery 封装 JSON。封装的 vaultId 和 keyRevision 必须与当前库一致。

两个封装分别为 master 与 recovery，同属请求中的 vaultId，初始 keyRevision 为 1。封装的 ciphertext 必须是 48 字节的规范 Base64url，包含被封装的 32 字节库密钥和 GCM tag。服务器不能证明两个封装包含相同库密钥，也不能校验加密业务内容的语义。

建库共享已有的账户/requestId 回执命名空间。摘要包含操作域、可信账户及全部规范化字段。一个 batch 插入回执、当前代次、账户唯一库和两个封装。失败整批回滚，不用 REPLACE 或忽略冲突的写入掩盖状态。

相同请求重复或并发执行，返回最初保存的结果。不同内容复用 ID、已有库另起建库请求、跨操作复用 ID均返回冲突。对象写入继续使用原有提交算法。查询回执按账户与 ID 同时限制，不泄露其他账户是否使用了同一 ID。

库已存在而封装缺失、封装版本错配或保存的回执不符合支持的结果 schema 时，返回存储不可用，不返回新用户状态或未知结果。后续 P06 接入 restore HTTP 时再扩展回执结果联合。

## 选择与取舍

选择草案 B 的单事务完整读取和共享回执命名空间。它使后续 Web 和 iOS 调用方不必协调两个独立 HTTP 资源，也避免引入第二套回执生命周期。

草案 A 的顺序读取加 keyRevision 匹配同样可以安全拒绝错配，但未来密钥轮换时需要处理两次查询之间的状态变化。本单元接受小幅重构私有快照 SQL 构造和解析，换取服务端拥有完整快照一致性。

从草案 A 保留两项约束。缺失封装必须作为完整性错误处理；不同操作的回执不能解析失败后伪装成“尚未提交”。保留原 P03 公共格式，拒绝把封装直接加入 vaults 的可空列。

Cloudflare 明确说明 batch 为事务，任一语句失败会回滚整个序列，见 [D1 batch 官方说明](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)。本地测试仍需证明实际读写结果，不能用文档替代运行证据或远程 D1 压力测试。

## 验收边界

接口只接受配置的同源 URL。写请求要求精确 Origin，并拒绝跨站 Fetch Metadata。建库请求上限 16 KiB，对象请求上限 256 KiB。响应 no-store，不记录正文、凭据、底层异常或密文。严格拒绝未知明文字段。以上是本单元 API 上限，不是最终全库配额或性能预算。

使用真实 Better Auth 登录、本地 Workers/D1 和真实虚构密文，覆盖以下行为。

1. 未建库为空。建库后能以正确虚构口令解封装，保存密文后能读回解密。
2. 相同与不同的并发建库只保留正确的一套库、代次、封装和回执。
3. 每个建库写入边界注入故障后无残留，原请求可重试。
4. 两个同版本对象写入仅一次成功，另一次冲突。响应丢失后查询和重试不重复提交。
5. 账户间读取、写入和回执查询隔离，管理员也没有他人密码库特权。
6. 缺失、撤销、停用邀请、缺失权限和诊断 Cookie 均不能访问。
7. 错误来源、畸形 JSON、身份错配、未知明文字段、错误封装及超限正文被拒绝。
8. 检查实际业务表、请求与响应中的虚构明文标记。用解密结果确认密文写入并非空操作。
9. 完整复跑 P03、P04 集成、协议向量和构建边界。

Workers 测试运行时不允许 `hash-wasm` 动态编译，不能在那里执行客户端 Argon2id。初始封装改由可重跑的 Node fixture 生成器产生，并以 Node 测试验证 master 与 recovery 解封装。Workers 测试使用同一真实密文，验证持久化后封装逐字段一致及真实 AES-GCM 对象读写。不得通过降低 KDF 参数、替代加密或放宽 workerd 限制让测试通过。该组合不冒充尚未接入的浏览器建库流程。

## 吞吐安排与后续

阻塞步骤先完成两份设计比较，再写真实登录驱动的验收用例。一个实现 owner 修改耦合的协议、仓储和 HTTP 边界，当前执行者只负责文档与最终复查。独立审阅在实现完成后进行。构建与浏览器测试串行运行。

这个 API 单元不改变页面，不需要新界面录屏。P05 随后还要接入客户端建库和解锁、Worker 密钥生命周期、锁定清理、草稿、冲突界面、文件夹批量修改、回收站及跨设备刷新。总配额、回执清理、远程压力测试、最终 KDF 参数和 P07 独立安全评审仍待后续验证。

Model the Domain 促成完整快照和结果联合。Boundary Discipline 促成会话身份与输入解析边界。Make Operations Idempotent 促成同批保存稳定回执。Sequence Work into Verifiable Units 促成先验证 API，再接 UI。
