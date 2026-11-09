# P04 登录后导航与账户安全修复

目标是让管理员和普通用户使用共同入口，只在账户安全页主动改密，并在确认密码旁显示不一致提示。

## 原因

此前后端没有强制改密标记。问题在于登录后的唯一页面同时展示改密、邀请和退出，没有密码库与账户安全的独立导航。管理员看到的页面像管理表单，改密提示又使用整页共享 error 状态，错误会显示在邀请表单下面。

已用 Chromium 运行原界面复现。主导航不存在，密码不一致时确认框没有 aria-invalid，错误未关联字段。用户截图与此行为一致。

## 修复

- 登录后默认进入 `/vault`。管理员与普通用户共用密码库首页和账户安全入口。
- `/account/security` 只在用户主动进入时展示改密和退出所有设备。
- `/admin/users` 是管理员额外的邀请入口。普通用户直接访问会返回密码库首页，后端权限检查保持原样。
- 登录、改密和邀请各自管理错误、成功提示与受控密码状态。离开页面时表单卸载并清空状态。
- 两次密码不一致时，确认框旁即时显示提示，关联 aria-describedby 和 aria-invalid，并禁用提交。接口请求不会发出。

Model the Domain 促成独立路由和表单局部状态。Fix Root Causes 促成拆开登录后页面，而非只移动底部错误。Prove It Works 促成浏览器中的失败复现、字段位置与请求数量断言，以及线上真实账号检查。

吞吐检查先复现，再改页面，最后部署验证。页面改动由一个执行者完成，避免并行改写共享构建目录。后端没有变更，部署和浏览器检查顺序执行。默认独立 provider 不可用，未宣称跨模型或安全审查。新代理的注释检查未发现注释或 suppressions。

## 本地验证

失败复现与修复分开提交。原始输出如下。

```text
Locator: getByRole('navigation', { name: '主导航' })
Expected: visible
Error: element(s) not found
```

```text
Locator: getByLabel('确认新登录密码')
Expected: "true"
Received: ""
```

修复后原浏览器检查的输出如下。

```text
12 passed (20.6s)
```

Chromium 和 WebKit 覆盖管理员与普通用户的默认首页、主动进入安全页、离页清空密码、字段旁错误、错误位置、禁用提交、零次改密请求、修正后成功，以及普通用户无法打开管理页。完整 Workers/D1 集成测试 31 项通过。格式、类型与构建检查通过。

本地页面测试替代认证 HTTP，线上检查单独记录，不将二者混同。[本地截图](evidence/p04-navigation/review/webkit-mismatch.png)只包含虚构凭据。

## 上线范围

修复已发布到 https://keyora.gooney.app，Worker 版本为 `17130c8f-e1e5-4efc-b376-720ae00b8ab4`。没有数据库迁移，没有修改用户密码。用户随后告知已自行改密，验证须使用更新后的私密凭据，不能重置为旧密码。

当前真实密码库创建、解锁和同步尚未接入。两类用户进入相同锁定首页，不将演示数据或未接入功能显示为已经可用。

[线上机器报告](evidence/p04-navigation/remote/verification.json)记录九组通过结果。真实 Chromium 分别使用超级管理员与虚构成员完成登录、共同首页、账户安全入口、管理员导航、确认框错误和退出检查，没有替代账户接口。

验证使用用户更新后的私密凭据，没有重置或修改实际管理员密码。首次沿用旧凭据的尝试被认证接口拒绝，记录在 remote-old-credential.log，不计为新界面失败。实际用户的会话没有通过测试全部撤销，验证仅退出自有管理员会话。测试成员的改密和会话撤销仍完整验证，结束后停用虚构测试账户。

[线上共同首页](evidence/p04-navigation/remote/vault-home.png)与[线上账户安全截图](evidence/p04-navigation/remote/account-security.png)来自真实页面，不包含管理员登录密码。


吞吐检查如下。

- Blocking first steps。先用旧构建复现，再确定路由和错误所有权。
- Independent workstreams。前端路由、表单和测试由同一执行者顺序修改。
- Shared mutable state。构建与浏览器运行串行，避免覆盖 dist。
- Smallest safe decomposition。后端和数据库不变，只拆出三类表单组件，验证脚本同步适配导航。
