#!/usr/bin/env bash
# Idempotent Cloud Agent bootstrap for the Garmin Pilot / ForeFlight checklist converter.
# Run from the repository root. Safe to re-run.
set -euo pipefail

if [ ! -f package-lock.json ] || [ ! -f .nvmrc ]; then
  echo "Run this script from the repository root (package-lock.json and .nvmrc required)." >&2
  exit 1
fi

NODE_VERSION="$(tr -d '[:space:]' < .nvmrc)"
if [ -z "$NODE_VERSION" ]; then
  echo "Missing Node version in .nvmrc" >&2
  exit 1
fi

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
fi

set +u
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm install "$NODE_VERSION"
nvm alias default "$NODE_VERSION"
set -u

NODE_BIN_DIR="$NVM_DIR/versions/node/v${NODE_VERSION}/bin"
if [ ! -x "$NODE_BIN_DIR/node" ]; then
  echo "Node ${NODE_VERSION} was not installed at ${NODE_BIN_DIR}" >&2
  exit 1
fi
export PATH="${NODE_BIN_DIR}:$PATH"

sudo ln -sfn "$NODE_BIN_DIR/node" /usr/local/bin/node
sudo ln -sfn "$NODE_BIN_DIR/npm" /usr/local/bin/npm
sudo ln -sfn "$NODE_BIN_DIR/npx" /usr/local/bin/npx
if [ -e "$NODE_BIN_DIR/corepack" ]; then
  sudo ln -sfn "$NODE_BIN_DIR/corepack" /usr/local/bin/corepack
fi

sudo tee /etc/profile.d/cursor-node.sh >/dev/null <<PROFILE
# Prefer the Node version pinned in .nvmrc for login shells.
export PATH="\$HOME/.nvm/versions/node/v${NODE_VERSION}/bin:\$PATH"
PROFILE

# Non-login shells that source ~/.bashrc (this image does) pick up the same Node.
NODE_PATH_LINE="export PATH=\"\$HOME/.nvm/versions/node/v${NODE_VERSION}/bin:\$PATH\""
if [ -f "$HOME/.bashrc" ] && ! grep -q "versions/node/v${NODE_VERSION}/bin" "$HOME/.bashrc"; then
  printf '\n# Cloud Agent: prefer the Node version pinned in .nvmrc\n%s\n' "$NODE_PATH_LINE" >> "$HOME/.bashrc"
fi

PROTOC_VERSION=29.3
if ! /usr/local/bin/protoc --version 2>/dev/null | grep -q "libprotoc ${PROTOC_VERSION}"; then
  case "$(uname -m)" in
    x86_64) PROTOC_ARCH=x86_64 ;;
    aarch64|arm64) PROTOC_ARCH=aarch_64 ;;
    *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
  esac
  if ! command -v unzip >/dev/null 2>&1; then
    sudo DEBIAN_FRONTEND=noninteractive apt-get update
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y unzip
  fi
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/protoc.zip" \
    "https://github.com/protocolbuffers/protobuf/releases/download/v${PROTOC_VERSION}/protoc-${PROTOC_VERSION}-linux-${PROTOC_ARCH}.zip"
  sudo unzip -o "$tmp/protoc.zip" -d /usr/local
  rm -rf "$tmp"
fi

hash -r
echo "Using node $(node -v) at $(command -v node)"
echo "Using npm $(npm -v) at $(command -v npm)"
echo "Using protoc $(protoc --version) at $(command -v protoc)"

npm ci

# npm exec / npx prefers node_modules/.bin over PATH. genproto calls `npx protoc`.
mkdir -p node_modules/.bin
ln -sfn /usr/local/bin/protoc node_modules/.bin/protoc

npm run genproto
npm run genkeys

export DEBIAN_FRONTEND=noninteractive
npx playwright install --with-deps chromium firefox

test -f gen/ts/checklist.ts
test -f gen/ts/foreflight.ts
test -f gen/ts/garmin_pilot.ts
test -f src/environments/dev-keys.ts

echo "CLOUD_AGENT_INSTALL_OK"
