#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${repo_dir}"

npm run setup:check
npm test
npm run register
npm run service:install
sudo journalctl -u "${BOT_SERVICE_NAME:-discord-example.service}" -n 40 --no-pager
