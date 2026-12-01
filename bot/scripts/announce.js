// アップデートのお知らせを Discord に送る（GitHub Actions から実行）。
// 外部パッケージを使わないので npm install なしで動く。bot が止まっていても送れる。
//
//   node bot/scripts/announce.js --test                       テスト文を送る（メンションなし）
//   node bot/scripts/announce.js FILE [FILE...]               お知らせファイルを番号順に1通ずつ送る
//   node bot/scripts/announce.js --require-files FILE...      ファイルが1つもなければエラーにする
//
// 環境変数
//   DISCORD_BOT_TOKEN + DISCORD_UPDATE_CHANNEL_ID   bot の名前で送る（こちらを優先）
//   DISCORD_WEBHOOK_URL                             上が未設定のときの予備（移行期間用）
//   DISCORD_CROSSPOST=true                          アナウンスチャンネルなら、フォロー先のサーバーにも公開する
//   MENTION_ROLE_ID / QUIET_START_HOUR / QUIET_END_HOUR
//   DRY_RUN=true                                    送らずに内容だけ表示する
import { readFile } from 'node:fs/promises';
import {
  buildUpdateMessage,
  compareVersions,
  isQuietHour,
  TEST_TEXT,
  versionFromPath,
} from '../src/lib/updateNote.js';

const API = 'https://discord.com/api/v10';
const env = process.env;
const args = process.argv.slice(2);
const test = args.includes('--test');
const requireFiles = args.includes('--require-files');
const files = args.filter((a) => !a.startsWith('--'));
const dryRun = env.DRY_RUN === 'true';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(url, init, attempt = 1) {
  const res = await fetch(url, init);
  if (res.status === 429 && attempt <= 3) {
    const body = await res.json().catch(() => ({}));
    await sleep(Math.ceil((body.retry_after ?? 1) * 1000) + 250);
    return request(url, init, attempt + 1);
  }
  if (!res.ok) throw new Error(`Discord HTTP ${res.status}: ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

function makeSender() {
  if (env.DISCORD_BOT_TOKEN && env.DISCORD_UPDATE_CHANNEL_ID) {
    const headers = {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'DiscordBot (https://github.com/goshi4058/actis-web, 1.0) ACTIS-Update',
    };
    const channel = env.DISCORD_UPDATE_CHANNEL_ID;
    return {
      via: 'bot',
      async send(message) {
        const sent = await request(`${API}/channels/${channel}/messages`, {
          method: 'POST',
          headers,
          body: JSON.stringify(message),
        });
        if (env.DISCORD_CROSSPOST === 'true') {
          try {
            await request(`${API}/channels/${channel}/messages/${sent.id}/crosspost`, { method: 'POST', headers });
          } catch (err) {
            // アナウンスチャンネルでない等。お知らせ自体は送れているので止めない
            console.warn('公開（crosspost）できませんでした:', err.message);
          }
        }
      },
    };
  }
  if (env.DISCORD_WEBHOOK_URL) {
    return {
      via: 'webhook',
      async send(message) {
        await request(`${env.DISCORD_WEBHOOK_URL}?wait=true`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'ACTIS-Update/1.0' },
          body: JSON.stringify({ username: 'ACTIS Update', ...message }),
        });
      },
    };
  }
  return null;
}

const quiet = isQuietHour(new Date(), Number(env.QUIET_START_HOUR ?? 22), Number(env.QUIET_END_HOUR ?? 7));
const common = { mentionRoleId: env.MENTION_ROLE_ID || '', quiet };

const messages = [];
if (test) {
  messages.push({ label: 'テスト', message: buildUpdateMessage({ ...common, text: TEST_TEXT, test: true }) });
} else {
  const sorted = [...files].sort((a, b) => compareVersions(versionFromPath(a) || '0', versionFromPath(b) || '0'));
  for (const path of sorted) {
    const text = (await readFile(path, 'utf8')).trim();
    if (!text) {
      console.log(`${path} が空なので送りません。`);
      continue;
    }
    messages.push({ label: path, message: buildUpdateMessage({ ...common, version: versionFromPath(path), text }) });
  }
}

if (messages.length === 0) {
  console.log('送るお知らせはありません。');
  if (requireFiles) process.exit(1);
  process.exit(0);
}

const sender = dryRun ? { via: 'dry-run', send: async (m) => console.log(JSON.stringify(m, null, 2)) } : makeSender();
if (!sender) {
  console.error('DISCORD_BOT_TOKEN と DISCORD_UPDATE_CHANNEL_ID（または DISCORD_WEBHOOK_URL）が設定されていません。');
  process.exit(1);
}

console.log(`送信方法: ${sender.via}${quiet ? '（深夜のためサイレント）' : ''}`);
for (const { label, message } of messages) {
  await sender.send(message);
  console.log(`送信しました: ${label}`);
}
