#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
node_path="$(command -v node)"
service_name="${BOT_SERVICE_NAME:-discord-example.service}"
service_path="/etc/systemd/system/${service_name}"

if [[ ! "${service_name}" =~ ^[A-Za-z0-9_.@-]+\.service$ ]]; then
  echo "Invalid BOT_SERVICE_NAME: ${service_name}" >&2
  exit 1
fi

if [[ ! -f "${repo_dir}/.env" ]]; then
  echo "Missing ${repo_dir}/.env" >&2
  exit 1
fi

tmp_unit="$(mktemp)"
trap 'rm -f "${tmp_unit}"' EXIT
{
  printf '%s\n' '[Unit]'
  printf '%s\n' 'Description=Discord learning bot'
  printf '%s\n' 'After=network-online.target'
  printf '%s\n' 'Wants=network-online.target'
  printf '\n'
  printf '%s\n' '[Service]'
  printf '%s\n' 'Type=simple'
  printf 'User=%s\n' "$(id -un)"
  printf 'Group=%s\n' "$(id -gn)"
  printf 'WorkingDirectory=%s\n' "${repo_dir}"
  printf 'ExecStart=%s %s/app.js\n' "${node_path}" "${repo_dir}"
  printf '%s\n' 'Restart=on-failure'
  printf '%s\n' 'RestartSec=5'
  printf '%s\n' 'NoNewPrivileges=true'
  printf '%s\n' 'PrivateTmp=true'
  printf '\n'
  printf '%s\n' '[Install]'
  printf '%s\n' 'WantedBy=multi-user.target'
} > "${tmp_unit}"

if sudo test -f "${service_path}"; then
  sudo cp -a "${service_path}" "${service_path}.previous"
fi
sudo install -m 0644 "${tmp_unit}" "${service_path}"
sudo systemctl daemon-reload
sudo systemctl enable --now "${service_name}"
sudo systemctl restart "${service_name}"
sudo systemctl is-active --quiet "${service_name}"
echo "${service_name} is active with ${repo_dir} as its working directory."
