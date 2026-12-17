// ACTIS Discord bot（常駐）
// 機能を足すときは src/commands/ か src/events/ にファイルを1つ置くだけでよい（自動で読み込む）。
import { Client, Collection, GatewayIntentBits } from 'discord.js';
import { config } from './config.js';
import { loadCommands, loadEvents } from './loader.js';

const client = new Client({
  // 今はスラッシュコマンドとボタンだけなので Guilds のみ。
  // メッセージやメンバー参加に反応したくなったら、ここに Intent を足す
  // （GuildMembers・MessageContent は Developer Portal 側でも有効化が必要）。
  intents: [GatewayIntentBits.Guilds],
});

client.commands = new Collection();
for (const command of await loadCommands()) client.commands.set(command.data.name, command);

for (const event of await loadEvents()) {
  const run = (...args) =>
    Promise.resolve(event.execute(...args, client)).catch((err) =>
      console.error(`[event:${event.name}]`, err),
    );
  if (event.once) client.once(event.name, run);
  else client.on(event.name, run);
}

function shutdown(signal) {
  console.log(`${signal} を受け取ったので終了します`);
  client.destroy().finally(() => process.exit(0));
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));

await client.login(config.token);
