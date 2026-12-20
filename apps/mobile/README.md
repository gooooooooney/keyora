# Keyora Mobile (iOS & Android)

基于 Expo (React Native) 构建的 Keyora 移动端，位于同一 pnpm Monorepo 中，直接复用根目录的 `src/core`、`src/contracts` 与 `src/adapters/http`，与网页版共享同一份加密密码库与服务端 API。

## 安全与数据保障

- **零数据库破坏性变更**：移动端复用 Better Auth 既有 `auth_session` 表，通过签名 Bearer Token 鉴权，网页版 Cookie 与所有线上数据 100% 保持原样。
- **逐字节一致加密协议**：Argon2id + HKDF-SHA256 + AES-256-GCM，已通过 `tests/vectors/mobile-provider.test.ts` 与官方 v1 向量及网页端双向互通校验。
- **零明文落盘**：仅在系统安全存储（iOS Keychain / Android Keystore）保存服务器地址与会话令牌，主密码、恢复密钥、库密钥与明文记录均仅驻留内存并在锁定/切后台超时后清零。
- **防截屏与剪贴板保护**：解锁期间自动启用防截屏，复制密码/用户名后 30 秒自动清空剪贴板。

## 离线模式（一期 · 只读）

服务器不可达时的行为（详见 [docs/OFFLINE_ACCESS.md](../../docs/OFFLINE_ACCESS.md)）：

- 已登录设备断网启动时进入离线模式，直接进入解锁页；主密码在本机完成 Argon2id 派生与解封，错误的主密码无法打开缓存。
- 离线可查看、搜索、复制上次联网同步的密文快照内容；保存与所有写入操作联网后恢复。
- 本机缓存只保存服务器已持有的密文与密钥信封（应用缓存目录单文件，经 `accountVaultSchema` 校验），不含任何密钥或明文；退出登录、会话失效会同时清除缓存。
- 解锁页与密码库页均有"离线模式 · 上次同步时间"标识和"重试连接"入口。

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

## 本地 / GitHub Actions 生成未签名 iOS IPA（AltServer / AltStore 自签）

无需付费 Apple 开发者账号，可直接生成内置离线 JS 包的未签名 `.ipa` 并使用 AltServer / AltStore 自签安装到 iPhone：

### 方式一：在 macOS 上本地构建

确保已安装完整版 Xcode 与 CocoaPods，在仓库根目录执行：

```bash
pnpm mobile:ipa
```

构建产物输出至 `apps/mobile/dist/Keyora-<version>-unsigned.ipa`（可用 `--output` 自定义路径，或 `--skip-prebuild` 复用现有 `ios/` 目录加快二次打包）。

### 方式二：无 Mac 时通过 GitHub Actions 云端构建

打开 GitHub 仓库的 **Actions** -> **Build Mobile iOS IPA** -> 点击 **Run workflow**，等待构建完成后下载 `keyora-ios-unsigned-ipa` 产物压缩包并解压得到 `.ipa`。

### 安装到手机（AltServer / AltStore）

- **手机端 AltStore**：将 `.ipa` 隔空投送或传输到 iPhone，确保电脑运行 AltServer 且与手机在同一局域网（或数据线连接），在 AltStore 的「My Apps」点击左上角「+」选择该 `.ipa` 即可自动签名安装。
- **电脑端 AltServer**：按住 `Option`（Mac）或 `Shift`（Windows）点击菜单栏/托盘中的 AltServer 图标，选择 **Sideload .ipa...** -> 选择你的 iPhone 并选中该 `.ipa`。

## 云端打安装包（iOS TestFlight / Android APK）

无需本地配置复杂原生环境，可使用 Expo EAS Build：

```bash
npx eas-cli login
pnpm --filter @keyora/mobile eas:preview:android   # 生成可直接安装的 Android APK
pnpm --filter @keyora/mobile eas:preview:ios       # 生成 iOS 内部测试包（需 Apple 开发者账号）
pnpm --filter @keyora/mobile eas:production        # 生成上架商店版本
```

可在 `apps/mobile/app.json` 的 `expo.extra.apiOrigin` 中预填你的线上 Keyora 域名（例如 `https://keyora.example.com`），登录页会自动带出。
