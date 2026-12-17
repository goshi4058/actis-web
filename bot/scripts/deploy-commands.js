// スラッシュコマンドを Discord に登録する。コマンドを追加・変更したら1回実行する。
//   npm run deploy-commands            DISCORD_GUILD_ID があればそのサーバーだけ（すぐ反映）、なければ全体
//   npm run deploy-commands -- --global  全体に登録（反映に最大1時間ほど）
//   npm run deploy-commands -- --dry-run 登録せず内容だけ表示
import { REST, Routes } from 'discord.js';
import { loadCommands } from '../src/loader.js';

const dryRun = process.argv.includes('--dry-run');
const forceGlobal = process.argv.includes('--global');
const body = (await loadCommands()).map((c) => c.data.toJSON());

if (dryRun) {
  console.log(JSON.stringify(body, null, 2));
  process.exit(0);
}

const { config } = await import('../src/config.js');
if (!config.applicationId) throw new Error('DISCORD_APPLICATION_ID が設定されていません');

const rest = new REST().setToken(config.token);
const route =
  config.guildId && !forceGlobal
    ? Routes.applicationGuildCommands(config.applicationId, config.guildId)
    : Routes.applicationCommands(config.applicationId);
const result = await rest.put(route, { body });
console.log(`${result.length} 件のコマンドを登録しました（${config.guildId && !forceGlobal ? 'サーバー' : '全体'}）`);
