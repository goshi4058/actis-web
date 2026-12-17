// 環境変数の読み込み。.env はここで読む（Node 22 の process.loadEnvFile）。
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`環境変数 ${name} が設定されていません（.env.example を参照）`);
  return v;
}

export const config = {
  token: required('DISCORD_BOT_TOKEN'),
  applicationId: process.env.DISCORD_APPLICATION_ID || '',
  // コマンドをすぐ反映したいサーバー（空ならグローバル登録。反映に最大1時間ほどかかる）
  guildId: process.env.DISCORD_GUILD_ID || '',
  updateChannelId: process.env.DISCORD_UPDATE_CHANNEL_ID || '',
  mentionRoleId: process.env.MENTION_ROLE_ID || '',
  // 状態表示の更新間隔（分）
  presenceRefreshMinutes: Number(process.env.PRESENCE_REFRESH_MINUTES || 30),
};
