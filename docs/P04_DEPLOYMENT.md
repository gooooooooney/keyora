后续导航修复已部署，最新 Worker 版本和现场检查见 [P04 导航修复](P04_NAVIGATION_FIX.md)。以下保留首次部署记录。

# P04 邀请制版本部署记录

2026-11-09，用户授权部署上线，并纠正正式域名为 [keyora.gooney.app](https://keyora.gooney.app)。当前已发布邀请制密码登录版本。超级管理员为 gooney.me@gmail.com，密码使用用户通过私密输入提供的值，没有写入源码、迁移或报告。

## 线上环境

- Worker 为 keyora-p04，版本为 `550f68fd-10a1-48d2-81e7-ed129be8980b`。
- D1 为独立的 keyora-p04，ID 为 `2aab3514-c97d-4e10-bc4b-c9b4eb9a6d3e`，三份迁移均已应用。
- 正式配置为 wrangler.p04.deploy.jsonc，AUTH_ORIGIN 为 https://keyora.gooney.app。
- AUTH_SECRET 使用独立随机签名密钥并写入 Workers Secret，不复用本地或 P03 密钥。私密运维副本位于服务器 /root/.config/keyora/p04-auth-secret。
- 原 [kryora.gooney.app](https://kryora.gooney.app) 保留 P03 验收页，旧 Worker 和数据库没有删除或迁移。正式域名没有指向旧拼写。

管理员已在实际远程 D1 中初始化，重复运行初始化返回已有管理员且不修改密码。账户凭据、邀请与 superadmin 权限通过现有 D1 batch 创建。

## 实际线上验证

[机器报告](evidence/p04-deployment/verification.json)记录八组通过结果，全部请求使用正常 HTTPS 验证，没有替代认证接口、密码校验或数据库。

1. HTTPS 健康接口返回当前应用。
2. 实际超级管理员登录成功，Cookie 为 Secure、HttpOnly、SameSite=Strict，密码库处于 locked 状态。
3. 跨站邀请请求返回 403。
4. 管理员创建虚构测试成员，成员可登录，角色为 member，成员邀请用户返回 403。
5. 测试成员修改密码后，旧密码返回 401，新密码可登录，另一设备的旧会话失效。
6. 真实 Chromium 页面完成管理员登录、管理界面检查、刷新保持锁定与退出，截图只在密码输入清空后保存。
7. 管理员全部会话撤销后，原会话返回 null。
8. 虚构测试账户的邀请已停用，未删除任何账户。实际管理员密码没有更改。

[线上管理员截图](evidence/p04-deployment/administrator.png)来自实际浏览器会话，未录制网络 trace。报告、截图和日志没有密码、Cookie 或新用户的初始密码。

## 后续发布

```sh
pnpm check
pnpm exec wrangler d1 migrations apply KEYORA_DB --remote --config wrangler.p04.deploy.jsonc
pnpm deploy:p04
node scripts/verify-p04-remote.mjs <private-admin-password-file>
```

首次环境初始化使用 `node scripts/bootstrap-p04.mjs <email> <private-password-file> remote`。脚本默认 local，只有显式 remote 才使用远程 binding。重复执行不会重置已有管理员。迁移与发布仍须在相应用户授权范围内执行。

回退应用可恢复已有 Worker 版本，但不能回退数据库 schema。本次迁移均为增加表和索引，未删除旧数据。P03 入口仍独立可用，不将旧的诊断会话作为新认证的回退方式。

## 范围

本次上线提供管理员邀请、用户密码登录、改密和会话撤销。登录后停在密码库锁定页，尚未接入 P05 的真实密码库创建、解锁和同步。部署成功不等于真实密码库数据已开放，也不替代后续独立安全审查。

区域性能预算没有作为本次验证结论。没有升级付费套餐或接入邮件服务。PR 保持可审阅，未自动合并。
