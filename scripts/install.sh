#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/MMRStorm/agent-lens.git"
PLUGINS_ROOT="${HOME}/.gemini/config/plugins"
TARGET_DIR="${PLUGINS_ROOT}/agent-lens"

command -v node >/dev/null 2>&1 || { echo "Error: Node.js >= 20 is required."; exit 1; }
command -v git >/dev/null 2>&1 || { echo "Error: Git is required."; exit 1; }

mkdir -p "${PLUGINS_ROOT}"

if [ -d "${TARGET_DIR}/.git" ]; then
  echo "[agent-lens] Updating existing installation..."
  git -C "${TARGET_DIR}" pull --ff-only
else
  echo "[agent-lens] Cloning ${REPO_URL} into ${TARGET_DIR}..."
  git clone --depth 1 "${REPO_URL}" "${TARGET_DIR}"
fi

echo "[agent-lens] Installed successfully! Open Antigravity and ask: \"Open Agent Lens\""
