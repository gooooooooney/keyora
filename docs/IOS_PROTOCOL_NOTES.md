# Keyora iOS 接入备忘（P07）

本文档记录未来 iOS 接入需要满足的协议与能力要求，**本阶段不开发 App**，仅冻结协议事实，避免 Web 端演进破坏移动兼容。

## 1. 加密协议与测试向量

- 加密全部发生在客户端；iOS 端必须复现同一协议：Argon2id KDF（参数见 src/core/crypto/protocol.ts）+ AES-256-GCM（12B nonce、128b tag、AAD 绑定）。
- 协议向量：P03 已建立 `pnpm test:vectors` 向量集（tests/vectors），iOS 实现须通过同一组向量；密文、信封与备份文件格式（keyora-backup v1）逐字节兼容。
- 备份格式：JSON 信封 + base64url 字段，字段名与长度校验见 src/core/backup/format.ts；iOS 导入必须执行同样的 zod 等价校验。

## 2. 设备会话

- 登录会话由 better-auth 颁发（auth_session 表，Secure/HttpOnly/SameSite=Strict Cookie）。
- iOS 原生（非 WebView）接入需改用 bearer/token 会话或 ASWebAuthenticationSession 承载 Cookie；改造属协议变更，需独立评审，不在 P07。
- 会话撤销语义必须保持：退出所有设备 / 改密全撤 / 删除账户全撤，对原生会话同样生效。

## 3. Keychain 要求

- 主密码派生的中间密钥材料不落盘；如 iOS 提供「生物识别快速解锁」，只允许保存可被服务端撤销的封装副本（等价 WebAuthn PRF 思路），评审通过前不实现。
- 恢复密钥建议引导用户存入 iCloud Keychain 之外的用户自管位置；App 不得自动上传恢复密钥。

## 4. 自动填充

- iOS 自动填充要求 App Group + Credential Provider Extension（ASCredentialProviderViewController）。
- 密文字段映射：账号/密码/网站/备注与 Web 端 record 字段一一对应（src/core/domain/vault.ts recordSchema）；extension 内解密，宿主 App 不缓存明文数据库。
- 自动填充-extension 与主 App 的会话共享通过 Keychain 访问组；锁定状态必须两边一致。

## 5. 最低兼容与暂缓项

- 最低系统：iOS 16（WebCrypto/Argon2 可用性 + Secure Enclave KDF 可选）。
- 暂缓：Apple Watch、Siri 捷径、密码自动填充以外的分享扩展。
- 开放真实数据之前不启动任何 iOS 开发；协议向量冻结以 P03 向量集为基线，Web 端协议变更必须同步更新本文档。
