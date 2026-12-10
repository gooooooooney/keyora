#!/usr/bin/env bash
set -euo pipefail

# Build an unsigned standalone iOS .ipa for sideloading via AltServer / AltStore.
# Usage:
#   bash scripts/build-mobile-ipa.sh [options]
#   pnpm mobile:ipa [-- options]

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE_DIR="$ROOT_DIR/apps/mobile"

CONFIGURATION="Release"
SKIP_PREBUILD=0
KEEP_DERIVED_DATA=0
OUTPUT_IPA=""

usage() {
  cat <<'EOF'
Keyora iOS 未签名 IPA 打包脚本（适用于 AltServer / AltStore 自签安装）

用法:
  pnpm mobile:ipa
  bash scripts/build-mobile-ipa.sh [选项]

选项:
  -o, --output <path>           指定输出 .ipa 文件路径（默认: apps/mobile/dist/Keyora-<version>-unsigned.ipa）
  -c, --configuration <config>  Xcode 构建配置：Release（默认，内置离线 JS 包）或 Debug
      --skip-prebuild           跳过 expo prebuild --clean，复用现有 apps/mobile/ios 目录以加快构建
      --keep-derived-data       保留 apps/mobile/build/DerivedData 缓存目录
  -h, --help                    显示此帮助信息

前置要求:
  - macOS（需安装完整版 Xcode 与 CocoaPods）
  - Node.js >= 24、pnpm
  - 若当前电脑为 Windows / Linux，可在 GitHub 仓库的 Actions 页面运行
    "Build Mobile iOS IPA" 工作流直接生成并下载未签名 .ipa。
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -o|--output)
      [[ $# -ge 2 ]] || { echo "错误: $1 需要提供路径参数。" >&2; exit 1; }
      OUTPUT_IPA="$2"
      shift 2
      ;;
    -c|--configuration)
      [[ $# -ge 2 ]] || { echo "错误: $1 需要提供 Release 或 Debug。" >&2; exit 1; }
      CONFIGURATION="$2"
      shift 2
      ;;
    --skip-prebuild)
      SKIP_PREBUILD=1
      shift
      ;;
    --keep-derived-data)
      KEEP_DERIVED_DATA=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ "$CONFIGURATION" != "Release" && "$CONFIGURATION" != "Debug" ]]; then
  echo "错误: --configuration 仅支持 Release 或 Debug（当前值: $CONFIGURATION）。" >&2
  exit 1
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  cat >&2 <<'EOF'
错误: 本地编译 iOS .ipa 需要 macOS + Xcode 环境。
你也可以：
  1. 在 Mac 上拉取仓库后执行：pnpm mobile:ipa
  2. 或在 GitHub 仓库的 Actions 中手动触发 "Build Mobile iOS IPA" 工作流，
     等待构建完成后直接下载未签名的 .ipa 文件，再用 AltServer / AltStore 安装到手机。
EOF
  exit 1
fi

require_cmd() {
  local cmd="$1"
  local hint="$2"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "错误: 未找到命令 '$cmd'。$hint" >&2
    exit 1
  fi
}

require_cmd node "请先安装 Node.js >= 24。"
require_cmd pnpm "请先安装 pnpm（例如 corepack enable）。"
require_cmd xcodebuild "请从 App Store 安装完整版 Xcode 并执行 sudo xcode-select -s /Applications/Xcode.app/Contents/Developer。"
require_cmd pod "请先安装 CocoaPods（brew install cocoapods 或 sudo gem install cocoapods）。"
require_cmd ditto "macOS 系统工具 ditto 不可用。"

# Ensure xcode-select points to full Xcode, not just CommandLineTools.
DEVELOPER_DIR_CURRENT="$(xcode-select -p 2>/dev/null || true)"
if [[ "$DEVELOPER_DIR_CURRENT" == *"CommandLineTools"* ]]; then
  echo "错误: 当前 xcode-select 指向 CommandLineTools ($DEVELOPER_DIR_CURRENT)，请切换到完整版 Xcode：" >&2
  echo "  sudo xcode-select -s /Applications/Xcode.app/Contents/Developer" >&2
  exit 1
fi

export LANG="${LANG:-en_US.UTF-8}"
export LC_ALL="${LC_ALL:-en_US.UTF-8}"

# Resolve the actual Node binary (not a mise/asdf/volta shim), otherwise Xcode
# build phases running inside apps/mobile/ios/Pods can resolve an older global Node.
NODE_BIN="$(node -p 'process.execPath')"
NODE_VERSION="$(node -p 'process.versions.node')"
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if [[ ! -x "$NODE_BIN" ]]; then
  echo "错误: 无法解析真实的 Node 可执行文件路径（当前结果: $NODE_BIN）。" >&2
  exit 1
fi
if (( NODE_MAJOR < 20 )); then
  echo "错误: 当前 Node 版本为 v$NODE_VERSION ($NODE_BIN)，需要 Node >= 20（推荐 >= 24）。" >&2
  echo "请先切换到高版本 Node（例如: mise use node@24 或 nvm use 24）后再重新运行。" >&2
  exit 1
fi
NODE_BIN_DIR="$(dirname "$NODE_BIN")"
export NODE_BINARY="$NODE_BIN"
export PATH="$NODE_BIN_DIR:$PATH"
echo "==> 使用 Node v$NODE_VERSION ($NODE_BIN)"

APP_VERSION="$(node -p "require('$MOBILE_DIR/app.json').expo.version || '0.1.0'")"
APP_NAME="$(node -p "require('$MOBILE_DIR/app.json').expo.name || 'Keyora'")"

DIST_DIR="$MOBILE_DIR/dist"
BUILD_DIR="$MOBILE_DIR/build"
DERIVED_DATA_DIR="$BUILD_DIR/DerivedData"
STAGING_DIR="$(mktemp -d "${TMPDIR:-/tmp}/keyora-ipa.XXXXXX")"

cleanup() {
  rm -rf "$STAGING_DIR"
  if [[ "$KEEP_DERIVED_DATA" -eq 0 ]]; then
    rm -rf "$DERIVED_DATA_DIR"
  fi
}
trap cleanup EXIT

if [[ -z "$OUTPUT_IPA" ]]; then
  mkdir -p "$DIST_DIR"
  OUTPUT_IPA="$DIST_DIR/${APP_NAME}-${APP_VERSION}-unsigned.ipa"
else
  mkdir -p "$(dirname "$OUTPUT_IPA")"
  OUTPUT_IPA="$(cd "$(dirname "$OUTPUT_IPA")" && pwd)/$(basename "$OUTPUT_IPA")"
fi

echo "==> [1/5] 检查依赖"
if [[ ! -d "$ROOT_DIR/node_modules" \
   || ! -d "$MOBILE_DIR/node_modules" \
   || ! -d "$MOBILE_DIR/node_modules/babel-preset-expo" \
   || ! -f "$ROOT_DIR/node_modules/.modules.yaml" \
   || "$ROOT_DIR/pnpm-lock.yaml" -nt "$ROOT_DIR/node_modules/.modules.yaml" ]]; then
  echo "    同步 monorepo 依赖..."
  (cd "$ROOT_DIR" && pnpm install --frozen-lockfile)
fi

echo "==> [2/5] 生成 iOS 原生工程 (expo prebuild)"
if [[ "$SKIP_PREBUILD" -eq 0 || ! -d "$MOBILE_DIR/ios" ]]; then
  (cd "$MOBILE_DIR" && npx expo prebuild --platform ios --clean --no-install)
else
  echo "    已跳过 prebuild，复用现有 apps/mobile/ios"
fi

# Ensure Xcode build phases always use the real Node binary (bypassing mise/asdf/volta/nvm shims).
cat > "$MOBILE_DIR/ios/.xcode.env.local" <<EOF
export NODE_BINARY="$NODE_BIN"
export PATH="$NODE_BIN_DIR:\$PATH"
EOF

echo "==> [3/5] 安装 CocoaPods 原生依赖"
(
  cd "$MOBILE_DIR/ios"
  if ! pod install; then
    echo "    pod install 首次失败，尝试 --repo-update..."
    pod install --repo-update
  fi
)

WORKSPACE="$(find "$MOBILE_DIR/ios" -maxdepth 1 -name '*.xcworkspace' | head -n 1)"
if [[ -z "$WORKSPACE" ]]; then
  echo "错误: 未在 $MOBILE_DIR/ios 中找到 .xcworkspace。" >&2
  exit 1
fi
SCHEME="$(basename "$WORKSPACE" .xcworkspace)"

echo "==> [4/5] 编译未签名真机包 ($SCHEME / $CONFIGURATION / iphoneos)"
mkdir -p "$DERIVED_DATA_DIR"
xcodebuild \
  -workspace "$WORKSPACE" \
  -scheme "$SCHEME" \
  -configuration "$CONFIGURATION" \
  -sdk iphoneos \
  -destination "generic/platform=iOS" \
  -derivedDataPath "$DERIVED_DATA_DIR" \
  NODE_BINARY="$NODE_BIN" \
  CODE_SIGN_IDENTITY="" \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGNING_ALLOWED=NO \
  AD_HOC_CODE_SIGNING_ALLOWED=NO \
  ENABLE_BITCODE=NO \
  build

PRODUCTS_DIR="$DERIVED_DATA_DIR/Build/Products/${CONFIGURATION}-iphoneos"
APP_BUNDLE="$(find "$PRODUCTS_DIR" -maxdepth 1 -name '*.app' | head -n 1)"
if [[ -z "$APP_BUNDLE" || ! -d "$APP_BUNDLE" ]]; then
  echo "错误: 构建未生成 .app 产物（检查目录: $PRODUCTS_DIR）。" >&2
  exit 1
fi

if [[ "$CONFIGURATION" == "Release" && ! -f "$APP_BUNDLE/main.jsbundle" ]]; then
  echo "警告: 未在 $(basename "$APP_BUNDLE") 中检测到 main.jsbundle，请检查 Metro 打包日志。" >&2
fi

echo "==> [5/5] 封装 Payload 并生成 .ipa"
mkdir -p "$STAGING_DIR/Payload"
APP_BASENAME="$(basename "$APP_BUNDLE")"
ditto "$APP_BUNDLE" "$STAGING_DIR/Payload/$APP_BASENAME"

# Remove any leftover signature folders so AltServer / AltStore cleanly re-signs with your Apple ID.
find "$STAGING_DIR/Payload/$APP_BASENAME" -name "_CodeSignature" -type d -prune -exec rm -rf {} +
rm -f "$STAGING_DIR/Payload/$APP_BASENAME/embedded.mobileprovision"

rm -f "$OUTPUT_IPA"
(
  cd "$STAGING_DIR"
  ditto -c -k --sequesterRsrc --keepParent Payload "$OUTPUT_IPA"
)

IPA_SIZE="$(du -h "$OUTPUT_IPA" | awk '{print $1}')"

cat <<EOF

✅ IPA 构建完成！
   应用名称: $APP_NAME ($APP_VERSION)
   构建模式: $CONFIGURATION (未签名，可直接用于 AltServer / AltStore 自签)
   输出文件: $OUTPUT_IPA ($IPA_SIZE)

📱 使用 AltServer / AltStore 安装到手机：
   方式 A（通过手机上的 AltStore）:
     1. 将上方 .ipa 文件隔空投送（AirDrop）或发送到 iPhone 的「文件」App。
     2. 确保电脑运行 AltServer 且与手机处于同一 Wi-Fi（或数据线连接）。
     3. 打开手机上的 AltStore ->「My Apps」-> 点击左上角「+」-> 选择该 .ipa 完成自签安装。

   方式 B（直接在电脑 AltServer 安装）:
     1. 按住 Option（Mac）或 Shift（Windows）点击菜单栏/托盘中的 AltServer 图标。
     2. 选择「Sideload .ipa...」-> 选择你的 iPhone -> 选中上方 .ipa 文件并输入 Apple ID 即可。
EOF
