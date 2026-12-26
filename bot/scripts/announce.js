// アップデートのお知らせを Discord に送る（GitHub Actions から実行）。
// 外部パッケージを使わないので npm install なしで動く。bot が止まっていても送れる。
//
//   node bot/scripts/announce.js --test                       テスト文を送る（メンションなし）
//   node bot/scripts/announce.js FILE [FILE...]               お知らせファイルを番号順に1通ずつ送る
//   node bot/scripts/announce.js --require-files FILE...      ファイルが1つもなければエラーにする
//
// お知らせと同じ場所に v0.3.1-1.png 〜 v0.3.1-4.png を置くと、v0.3.1.md のお知らせに付けて送る
// （bot に「ファイルを添付」の権限が要る。画像が受け付けられなければ、文章だけで送る）
//
// 環境変数
//   DISCORD_BOT_TOKEN + DISCORD_UPDATE_CHANNEL_ID   bot の名前で送る（こちらを優先）
//   DISCORD_WEBHOOK_URL                             上が未設定のときの予備（移行期間用）
//   DISCORD_CROSSPOST=true                          アナウンスチャンネルなら、フォロー先のサーバーにも公開する
//   MENTION_ROLE_ID / QUIET_START_HOUR / QUIET_END_HOUR
//   DRY_RUN=true                                    送らずに内容だけ表示する
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import {
  buildUpdateMessage,
  compareNotePaths,
  fixFromPath,
  imagePathsFor,
  isQuietHour,
  TEST_TEXT,
  versionFromPath,
  withImages,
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
  if (!res.ok) {
    const error = new Error(`Discord HTTP ${res.status}: ${await res.text()}`);
    error.status = res.status;
    throw error;
  }
  return res.status === 204 ? null : res.json();
}

/** 送信する本文。画像があれば multipart にする（Content-Type は fetch が付ける） */
function requestInit(headers, message, images) {
  if (!images.length) {
    return { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(message) };
  }
  const form = new FormData();
  form.append('payload_json', JSON.stringify(withImages(message, images.map((image) => image.name))));
  images.forEach((image, i) => form.append(`files[${i}]`, new Blob([image.data], { type: 'image/png' }), image.name));
  return { method: 'POST', headers, body: form };
}

/** 画像つきで送る。Discord に断られたとき（権限がない・大きすぎるなど）だけ、文章だけで送り直す */
async function post(url, headers, message, images) {
  if (images.length) {
    try {
      return await request(url, requestInit(headers, message, images));
    } catch (err) {
      // 4xx は「投稿されていない」ことが確かな断り。5xx や通信の失敗は、届いているかもしれないので送り直さない
      if (!(err.status >= 400 && err.status < 500)) throw err;
      console.warn(`::warning::画像を付けられなかったので、文章だけで送ります: ${err.message}`);
    }
  }
  return request(url, requestInit(headers, message, []));
}

async function readImages(path) {
  const images = [];
  for (const file of imagePathsFor(path)) {
    const data = await readFile(file).catch(() => null);
    if (data) images.push({ name: basename(file), data });
  }
  return images;
}

function makeSender() {
  if (env.DISCORD_BOT_TOKEN && env.DISCORD_UPDATE_CHANNEL_ID) {
    const headers = {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      'User-Agent': 'DiscordBot (https://github.com/goshi4058/actis-web, 1.0) ACTIS-Update',
    };
    const channel = env.DISCORD_UPDATE_CHANNEL_ID;
    return {
      via: 'bot',
      async send(message, images) {
        const sent = await post(`${API}/channels/${channel}/messages`, headers, message, images);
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
      async send(message, images) {
        await post(`${env.DISCORD_WEBHOOK_URL}?wait=true`, { 'User-Agent': 'ACTIS-Update/1.0' }, { username: 'ACTIS Update', ...message }, images);
      },
    };
  }
  return null;
}

const quiet = isQuietHour(new Date(), Number(env.QUIET_START_HOUR ?? 22), Number(env.QUIET_END_HOUR ?? 7));
const common = { mentionRoleId: env.MENTION_ROLE_ID || '', quiet };

const messages = [];
if (test) {
  messages.push({ label: 'テスト', images: [], message: buildUpdateMessage({ ...common, text: TEST_TEXT, test: true }) });
} else {
  const sorted = [...files].sort(compareNotePaths);
  for (const path of sorted) {
    const text = (await readFile(path, 'utf8')).trim();
    if (!text) {
      console.log(`${path} が空なので送りません。`);
      continue;
    }
    messages.push({ label: path, images: await readImages(path), message: buildUpdateMessage({ ...common, version: versionFromPath(path), fix: fixFromPath(path), text }) });
  }
}

if (messages.length === 0) {
  console.log('送るお知らせはありません。');
  if (requireFiles) process.exit(1);
  process.exit(0);
}

const sender = dryRun ? { via: 'dry-run', send: async (m, images) => console.log(JSON.stringify(withImages(m, images.map((image) => image.name)), null, 2)) } : makeSender();
if (!sender) {
  console.error('DISCORD_BOT_TOKEN と DISCORD_UPDATE_CHANNEL_ID（または DISCORD_WEBHOOK_URL）が設定されていません。');
  process.exit(1);
}

console.log(`送信方法: ${sender.via}${quiet ? '（深夜のためサイレント）' : ''}`);
for (const { label, message, images } of messages) {
  await sender.send(message, images);
  console.log(`送信しました: ${label}（画像 ${images.length}枚）`);
}
