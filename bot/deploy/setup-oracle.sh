#!/usr/bin/env bash
# ACTIS Discord bot を Oracle Cloud（Always Free の VM）に入れる初期設定。
# Ubuntu 22.04/24.04 と Oracle Linux 8/9 に対応。VM に SSH で入って1回だけ実行する:
#
#   sudo bash setup-oracle.sh
#
# リポジトリは非公開なので、このファイルは GitHub の画面から PC に保存し、scp で VM に送る（bot/README.md）。
# 途中で GitHub のトークン（actis-web の Contents: Read-only だけのもの）を聞かれる。
#
# 終わったら /etc/actis-bot.env にトークンなどを書いて
#   sudo systemctl restart actis-bot
set -euo pipefail

REPO_URL="https://github.com/goshi4058/actis-web.git"
BRANCH="${ACTIS_BRANCH:-main}"
APP_DIR="/opt/actis-web"
ENV_FILE="/etc/actis-bot.env"
# 非公開リポジトリを読むための認証。トークンは設定ファイルの GITHUB_TOKEN から、git が必要なときだけ読む
GIT_HELPER='!f() { [ "$1" = get ] || exit 0; echo username=x-access-token; sed -n "s/^GITHUB_TOKEN=/password=/p" /etc/actis-bot.env; }; f'
export GIT_TERMINAL_PROMPT=0

if [ "$(id -u)" -ne 0 ]; then
  echo "sudo bash $0 で実行してください" >&2
  exit 1
fi

echo "== Node.js 22 と git を入れます"
if command -v apt-get >/dev/null; then
  apt-get update -y
  apt-get install -y ca-certificates curl git
  if ! node -v 2>/dev/null | grep -q '^v2[2-9]'; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  fi
elif command -v dnf >/dev/null; then
  dnf install -y git curl
  if ! node -v 2>/dev/null | grep -q '^v2[2-9]'; then
    dnf module reset -y nodejs || true
    dnf module enable -y nodejs:22
    dnf install -y nodejs
  fi
else
  echo "apt か dnf のある OS（Ubuntu / Oracle Linux）で実行してください" >&2
  exit 1
fi
node -v

echo "== メモリが 2GB 未満ならスワップ 1GB を用意します"
if [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 2000000 ] && ! swapon --show | grep -q .; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 実行用ユーザー actis を作ります"
id actis >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin actis

echo "== GitHub のトークン"
if ! grep -qs '^GITHUB_TOKEN=.\+' "$ENV_FILE"; then
  read -rsp "GitHub のトークンを貼り付けて Enter（画面には出ません）: " TOKEN
  echo
  [ -n "$TOKEN" ] || { echo "トークンが空です" >&2; exit 1; }
  touch "$ENV_FILE"
  chown root:actis "$ENV_FILE"
  chmod 640 "$ENV_FILE"
  sed -i '/^GITHUB_TOKEN=/d' "$ENV_FILE"
  printf '\nGITHUB_TOKEN=%s\n' "$TOKEN" >> "$ENV_FILE"
  unset TOKEN
fi

echo "== リポジトリを取ってきます（$BRANCH）"
if [ ! -d "$APP_DIR/.git" ]; then
  rm -rf "$APP_DIR"
  git clone -c credential.https://github.com.helper="$GIT_HELPER" --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
else
  # 前回と違うブランチを指定されたら切り替える
  git config --global --add safe.directory "$APP_DIR"
  git -C "$APP_DIR" config credential.https://github.com.helper "$GIT_HELPER"
  git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
  git -C "$APP_DIR" checkout -B "$BRANCH" FETCH_HEAD
fi
if [ ! -f "$APP_DIR/bot/package.json" ]; then
  echo "ブランチ $BRANCH に bot/ がありません。main に入る前は ACTIS_BRANCH=bot/discord-bot を付けて実行してください" >&2
  exit 1
fi
chown -R actis:actis "$APP_DIR"
sudo -u actis bash -c "cd '$APP_DIR/bot' && npm ci --omit=dev"

echo "== 設定ファイル $ENV_FILE"
if ! grep -q '^DISCORD_BOT_TOKEN=' "$ENV_FILE"; then
  grep -v '^GITHUB_TOKEN=' "$APP_DIR/bot/.env.example" >> "$ENV_FILE"
fi
chown root:actis "$ENV_FILE"
chmod 640 "$ENV_FILE"

echo "== 自動起動を設定します"
install -m 644 "$APP_DIR/bot/deploy/actis-bot.service" /etc/systemd/system/actis-bot.service
install -m 755 "$APP_DIR/bot/deploy/update.sh" /usr/local/bin/actis-bot-update
systemctl daemon-reload
systemctl enable actis-bot

if grep -q '^DISCORD_BOT_TOKEN=.\+' "$ENV_FILE"; then
  systemctl restart actis-bot
  echo "起動しました。ログ: journalctl -u actis-bot -f"
else
  echo
  echo "あと少しです:"
  echo "  1. sudo nano $ENV_FILE でトークンなどを書く"
  echo "  2. sudo -u actis bash -c 'cd $APP_DIR/bot && set -a && . $ENV_FILE && npm run deploy-commands'"
  echo "  3. sudo systemctl restart actis-bot"
  echo "  ログ: journalctl -u actis-bot -f"
fi
