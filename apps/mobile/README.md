# Keyora Mobile (iOS & Android)

基于 Expo (React Native) 构建的 Keyora 移动端，位于同一 pnpm Monorepo 中，直接复用根目录的 `src/core`、`src/contracts` 与 `src/adapters/http`，与网页版共享同一份加密密码库与服务端 API。

## 安全与数据保障

- **零数据库破坏性变更**：移动端复用 Better Auth 既有 `auth_session` 表，通过签名 Bearer Token 鉴权，网页版 Cookie 与所有线上数据 100% 保持原样。
- **逐字节一致加密协议**：Argon2id + HKDF-SHA256 + AES-256-GCM，已通过 `tests/vectors/mobile-provider.test.ts` 与官方 v1 向量及网页端双向互通校验。
- **零明文落盘**：仅在系统安全存储（iOS Keychain / Android Keystore）保存服务器地址与会话令牌，主密码、恢复密钥、库密钥与明文记录均仅驻留内存并在锁定/切后台超时后清零。
- **防截屏与剪贴板保护**：解锁期间自动启用防截屏，复制密码/用户名后 30 秒自动清空剪贴板。

## 本地运行与真机预览

1. 先确保你的 Keyora 后端已部署本次包含移动端 Bearer 认证支持的新版 Worker（不影响任何已有数据）。
2. 在仓库根目录启动 Expo 开发服务：

```bash
pnpm mobile:start
```

3. 用手机安装 **Expo Go** 扫码即可预览，或在本地连接模拟器运行：

```bash
pnpm mobile:ios
pnpm mobile:android
```

## 云端打安装包（iOS TestFlight / Android APK）

无需本地配置复杂原生环境，可使用 Expo EAS Build：

```bash
npx eas-cli login
pnpm --filter @keyora/mobile eas:preview:android   # 生成可直接安装的 Android APK
pnpm --filter @keyora/mobile eas:preview:ios       # 生成 iOS 内部测试包（需 Apple 开发者账号）
pnpm --filter @keyora/mobile eas:production        # 生成上架商店版本
```

可在 `apps/mobile/app.json` 的 `expo.extra.apiOrigin` 中预填你的线上 Keyora 域名（例如 `https://keyora.example.com`），登录页会自动带出。
