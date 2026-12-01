// 起動時: ログを出し、状態表示（「🚆 ACTIS Web v0.2.2.1」）を最新のお知らせの番号にする。
import { ActivityType, Events } from 'discord.js';
import { config } from '../config.js';
import { fetchLatestNote } from '../lib/github.js';

async function refreshPresence(client) {
  let state = '🚆 actis-web.pages.dev';
  try {
    const note = await fetchLatestNote({ force: true });
    if (note?.version) state = `🚆 ACTIS Web v${note.version}`;
  } catch (err) {
    console.warn('[presence] 最新バージョンを取得できませんでした:', err.message);
  }
  client.user.setPresence({
    status: 'online',
    activities: [{ type: ActivityType.Custom, name: 'custom', state }],
  });
}

export default {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`ログインしました: ${client.user.tag}（${client.guilds.cache.size} サーバー）`);
    await refreshPresence(client);
    const ms = Math.max(5, config.presenceRefreshMinutes) * 60 * 1000;
    setInterval(() => refreshPresence(client), ms).unref();
  },
};
