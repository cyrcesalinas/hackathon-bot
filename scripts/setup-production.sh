#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${repo_dir}"

npm ci
npm run setup:check
npm test
if [[ "${SKIP_LIVELABS_SETUP:-0}" != '1' ]]; then
  npm run livelabs:install
fi
npm run register
npm run service:install
sudo journalctl -u "${BOT_SERVICE_NAME:-discord-example.service}" -n 40 --no-pager
