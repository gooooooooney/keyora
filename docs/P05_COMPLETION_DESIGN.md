# P05 完成功能的设计与验收边界

## 目标与基线

2026-11-11 用户要求继续完成 P05 剩余功能，再判断能否合并。基线为 PR #6 的 `fc884908441d35b705689918a8e6987a270d8f6d`。本轮不自动合并、部署或开放真实密码。此前仅 API 单元的独立审阅不覆盖接下来的新实现。

P05 的全部原始门槛见 IMPLEMENTATION_PLAN.md。P03 最终设备/KDF 参数与 P07 安全评审仍是单列门槛，不冒充已经完成。

## 结构选择

两份独立 Codex 草案分别比较任务级 Worker 与密钥 RPC。选择草案 A 的任务级 Worker，集中持有密钥、已提交模型、当前密文元数据和待确认请求。React 只持有可清理的视图与编辑草稿，避免每个调用方协调加密、发请求、回执和版本。

从草案 B 保留固定编辑基线、数据路由导航阻止、网络失败与会话失效的区分。保留纯 domain 类型与原有黑白灰、Geist、细边框和响应式列表详情布局，不导入 demo 控制器或模拟服务。默认异模型 provider 不可用，已获授权使用 Codex 分工，未执行异模型交叉裁判。

## 共享后端合同

现有建库、单对象写入和回执查询保持。新增 `POST /api/v1/vault/batches`，使用同一账户/requestId 命名空间。

```ts
type Change =
  | {kind: "put"; expectedObjectRevision: number | null; object: EncryptedObject; deletedAt: number | null}
  | {kind: "delete"; objectId: ObjectId; objectKind: "record" | "folder"; expectedObjectRevision: number};
type ObjectBatch = {
  requestId: string; vaultId: VaultId; generationId: GenerationId;
  expectedVaultRevision: number; expectedKeyRevision: number; changes: Change[];
};
type BatchResult = {
  kind: "batch-committed"; requestId: string; generationId: GenerationId;
  vaultRevision: number; changedCount: number;
};
```

所有输入使用 strict schema。目标 ID 唯一，put 的对象身份与根命令相同，版本准确增加一。文件夹 put 的 deletedAt 必须为 null。按对象 ID 排序后哈希全部字段和操作域，保存固定结果。相同命令并发或重试返回原回执，跨操作或不同内容复用 ID 冲突。

生产 API 的边界为最多 5000 个记录、200 个文件夹，每个 ciphertext 最多 128 KiB，当前代次 ciphertext 加 nonce 总计最多 8 MiB，批量正文最多 16 MiB。它们是可验证的应用预算，不是声称已经测定的云容量或服务费用。只删数据的操作允许逐步降低已有超额库，不能添加数据。超额返回明确容量错误，不自动截断。

批量 SQL 使用 UTF-8 不超过 1,000,000 字节的 JSON 分块与 json_each，每条语句绑定数远小于 100。一个 D1 batch 同时提交回执、全库 CAS、所有对象前置条件、put/delete 和事务清理。并发版本或任一分块失败须回滚全部操作。

旧 `/mutations` 也必须遵守生产容量。优先使用回执感知、准确 expectedVaultRevision 耦合的预检，再调用 P03 的已有 CAS。若预检期间另一写入提交，最终 CAS 必须拒绝；若相同请求已经提交，必须仍由原仓储返回旧回执，不能因新版本或容量误拒绝重试。实现若选择事务内附加 guard，需完整回归原失败边界测试。

## 回收站与定时清理

原 ARCHITECTURE.md:91-101 已明确接受服务端可见 deletedAt/purgeAt，以便锁定时进行到期清理。最初设计 brief 把时间也限定为不可见，属于过度限制，本次综合方案恢复原要求。

名称、用户名、密码、网址、备注、收藏和文件夹归属仍在客户端加密。记录密文内保留 deletedAt，同时在写入命令传相同的 GC 元数据。服务端只按 deletedAt 计算 purgeAt=deletedAt+30天，不接受任意 purgeAt。两个 GC 时间作为数据库 sidecar，不改变 P03 的 AES-GCM 对象格式与 AAD。

完整账户快照增加 `trash: Array<{objectId,deletedAt,purgeAt}>`，与封装/对象在同一个读事务中取得。P03 的旧快照形状不变。客户端检查该 sidecar 与解密记录的删除状态一致，损坏时拒绝展示。

增加本地可测试的 scheduled handler 与部署配置中的定时任务。它只清理当前代次的到期记录，并在同一个事务中递增受影响密码库版本。与恢复或编辑冲突时安全跳过，重复执行不再递增版本。没有公开维护接口，也不访问密钥。客户端解锁或刷新时的过期清理可作为补充，不替代服务器定时行为。代码配置不等于本轮执行部署。

## 客户端与密钥生命周期

Worker 提供 inspect、prepare-setup、confirm-setup、unlock、refresh、apply intent 和 reconcile 任务。它拥有库密钥、完整已提交模型和已加密的待确认请求。回应只含 UI 所需数据和状态，绝不回传库密钥。恢复密钥只在建库确认阶段回应一次。

Worker 消息 schema 由客户端 owner 在 `src/contracts/vault-worker.ts` 定义并先冻结。主线程 bridge 拥有 Worker 实例、RPC 请求 ID 和 epoch。手动/闲置锁定、账户切换、明确会话失效、退出、路由卸载和 pagehide 均同步增加 epoch、移除回调并终止 Worker，清除视图、搜索、草稿、冲突、恢复密钥和待确认状态。迟到的消息、请求或错误不能恢复秘密。

主密码使用现有候选 KDF 参数，在真实浏览器 Worker 中运行，不降低参数。新建库先生成密钥及封装，展示恢复密钥并要求保存确认与末尾字符核对，之后才允许 POST。登录密码不用于解锁。解锁必须验证完整 domain 结构、ID、种类、内外 revision、文件夹引用和 GC sidecar，任一损坏都不能展示部分内容。

默认闲置 5 分钟，有限可选时长和主题可持久化，其他秘密均不写浏览器持久存储。焦点/可见性变化也检查墙钟时间。每个账户的 BroadcastChannel 只传锁定、退出或更新控制信号。收到锁定立即清理。

生产应用改用 data router，保护未保存编辑的导航。确认离开密码库后锁定；取消离开不清草稿。普通干净离开也终止 Worker。beforeunload 只负责提示，pagehide 才进行确定卸载。焦点上的账户网络校验失败要保留草稿；明确 null/401 必须清理。点击退出先锁定，再等待服务器响应。

## 同步、草稿和未知提交

编辑器在打开时固定对象基线 revision。刷新可更新远端已提交模型，但不改草稿或基线。同记录变化或 409 显示冲突与当前版本，秘密默认遮挡。使用服务器版本是明确丢弃；保留我的修改是明确采用新基线，然后另点保存。远端已永久删除时只能明确另建记录，不静默复活原 ID。

断网、超时、丢响应或 503 均保留已生成密文命令与 requestId。结果未明时不允许另起写入，提供核对回执和重试原请求。404 回执不是未提交证明。只有确认响应或正确回执才显示已保存。Worker 串行处理读写；锁定从主线程直接终止，不排在慢 KDF 后面。

删除记录、恢复和收藏都写新版本密文。删除文件夹从一份完整模型计算所有关联记录，重新加密为未分类，并与文件夹删除放在同一批次。永久删除需确认。回收站到期清理与恢复并发必须受全库/对象版本条件保护。

## 实现分工与共享状态

- 后端 owner 独占 vault 合同、SQL、迁移、正式路由、scheduled 与集成测试，先发布 schema 供客户端读取，不写 UI。
- 客户端 owner 独占纯 domain intents、任务级 Worker、HTTP adapter、bridge/hook、正式界面和账号壳集成，先冻结消息 schema，不修改后端合同。保留 demo 独立。
- 验证 owner 独占隔离本地 HTTPS 测试环境、P05 Playwright 配置、浏览器/性能/录屏脚本、package/CI 与必要 Vite 本地测试入口。源码正在构建时不运行共享 dist 构建。
- 当前执行者持有文档、决策记录、diff 综合与最终判定。所有构建/浏览器运行串行，经三个 owner 明确交接后开始。

## 完成判据

十条 P05 lane 都要有真实行为断言与证据。浏览器使用真实 Cookie 登录、Worker 加密、HTTPS 和隔离本地 D1。只允许延迟或丢弃实际响应注入传输错误，不替代认证、加密或数据库。

截图覆盖建库、恢复密钥确认、锁定、空库、列表、详情、编辑和冲突，以及桌面/手机、浅色/深色。录制 30 至 60 秒成功及失败流程。检查真实请求、业务表、日志和浏览器存储无虚构秘密标记，并用成功解密作正向对照。

性能先验证真实 1000 条记录数量、版本和解密，再交替记录五次保存确认与第二设备显式刷新。记录原始样本、失败、工作量、中位数、范围与限制因素。提议预算各自中位数不超过 2 秒，超标就说明原因，不降低 KDF。

本地 HTTPS/D1 结果不能写成真实远程 D1 或真机性能。P03 真机参数与 P07 安全评审保持单列。用户还需审阅实际交互证据，因此最终判定需明确技术可合并与界面待审状态，不能自动合并。
