#!/usr/bin/env bash
# bot を最新の main に更新して再起動する。VM 上で: sudo actis-bot-update
# コマンドの定義を変えたときは --commands を付けると登録し直す。
set -euo pipefail
APP_DIR="/opt/actis-web"
ENV_FILE="/etc/actis-bot.env"

BRANCH="$(sudo -u actis git -C "$APP_DIR" branch --show-current)"
sudo -u actis git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
sudo -u actis git -C "$APP_DIR" reset --hard FETCH_HEAD
sudo -u actis bash -c "cd '$APP_DIR/bot' && npm ci --omit=dev"
if [ "${1:-}" = "--commands" ]; then
  sudo -u actis bash -c "cd '$APP_DIR/bot' && set -a && . '$ENV_FILE' && npm run deploy-commands"
fi
systemctl restart actis-bot
systemctl --no-pager --lines=5 status actis-bot
