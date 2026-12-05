#!/usr/bin/env bash
# 卫戍协议：盟约 · macOS / Linux start script. Docs: docs/DEPLOY.md
#   scripts/start.sh [--port 3001] [--no-open] [--no-local] [--no-assets] …   (arguments go to scripts/launch.mjs)
# Checks Node.js ≥ 22, runs `npm ci` on the first run, then scripts/launch.mjs (tools/setup.mjs → server → browser).
# 国内镜像：tools/assets/mirror.mjs 选 npm 源与素材源；镜像不通一律退回官方源。
# 全部走官方源：SP_NO_MIRROR=1 ./scripts/start.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js（需要 22 或更高，22 / 24 LTS）。Node.js not found."
  if [ "$(uname -s)" = "Darwin" ]; then
    echo "  安装：brew install node@22   或   https://nodejs.org/zh-cn/download"
  else
    echo "  安装：https://nodejs.org/zh-cn/download （或发行版的包管理器 / nvm / fnm）"
  fi
  exit 1
fi
if ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"; then
  echo "Node.js $(node -v) 太旧，需要 22 或更高（22 / 24 LTS）：https://nodejs.org/zh-cn/download"
  exit 1
fi

# 素材源：直连 GitHub 通就用直连，不通才启用前缀代理。探测失败留空 = 保持默认。
asset_source="$(node tools/assets/mirror.mjs --asset-source 2>/dev/null || true)"
[ -n "$asset_source" ] && export SP_ASSET_SOURCE="$asset_source"

if [ ! -f node_modules/ws/package.json ]; then
  # 首次运行才需要镜像：连不上镜像就留空，npm 用官方源。
  registry="$(node tools/assets/mirror.mjs --npm-registry 2>/dev/null || true)"
  if [ -n "$registry" ]; then
    export npm_config_registry="$registry"
    export npm_config_replace_registry_host=npmjs
  fi
  echo "[首次运行] 正在安装依赖 npm ci …"
  npm ci --no-audit --no-fund || npm install --no-audit --no-fund
fi

exec node scripts/launch.mjs "$@"
